'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const core = p => nodebb.require(p);
const db = core('./src/database');
const user = core('./src/user');
const sharp = core('sharp');
const nconf = core('nconf');
const upload = core('./src/middleware/multer');
const mediaRoot = path.resolve(nconf.get('base_dir'), '../runtime/banner-images');
const fail = (message,status=400) => Object.assign(new Error(message),{status});
const uuid = /^[a-f0-9-]{36}$/;
const boolean = value => value===true || value==='true' || value==='1';
const clean = (v,max) => typeof v==='string'?v.trim().slice(0,max):'';
async function settings() {
 const data=await db.getObject('maker:banner-settings')||{};
 return {enabled:data.enabled!=='0',autoplay:data.autoplay!=='0',interval:Math.min(20,Math.max(3,Number(data.interval)||6))};
}
async function all() {
 const ids=await db.getSortedSetRange('maker:banners',0,-1);
 return (await db.getObjects(ids.map(id=>'maker:banner:'+id))).filter(Boolean).sort((a,b)=>Number(a.order)-Number(b.order)||Number(a.created)-Number(b.created));
}
const exposed = row => ({id:row.id,title:row.title,caption:row.caption,link:row.link,label:row.label,enabled:row.enabled==='1',showText:row.showText!=='0',newTab:row.newTab==='1',order:Number(row.order),imageUrl:'/api/maker/banners/'+row.id+'/image'});
function validate(body) {
 const title=clean(body.title,100),caption=clean(body.caption,200),label=clean(body.label,10)||'广告';
 const order=Number(body.order);let link=clean(body.link,2000);
 if(!title)throw fail('请填写广告标题或图片说明');
 if(!['广告','社区推荐','活动'].includes(label))throw fail('广告标签无效');
 if(!Number.isInteger(order)||order<1||order>10000)throw fail('排序必须是 1–10000 的整数');
 if(link){
  if(/[\\\x00-\x20]/.test(link)||link.startsWith('//')||(!link.startsWith('/')&&!/^https?:\/\//i.test(link)))throw fail('链接仅支持站内路径或 HTTP/HTTPS 地址');
  let parsed;try{parsed=new URL(link,nconf.get('url'));}catch{throw fail('跳转链接格式无效');}
  if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)throw fail('跳转链接格式无效');
  link=link.startsWith('/')?parsed.pathname+parsed.search+parsed.hash:parsed.href;
 }
 return {title,caption,label,link,order,showText:body.showText===undefined?'1':boolean(body.showText)?'1':'0',enabled:boolean(body.enabled)?'1':'0',newTab:boolean(body.newTab)?'1':'0'};
}
async function existing(id) {
 if(!uuid.test(id))throw fail('广告不存在',404);
 const row=await db.getObject('maker:banner:'+id);if(!row)throw fail('广告不存在',404);return row;
}
async function saveImage(file) {
 if(!file||file.size>10*1024*1024)throw fail('请选择不超过 10 MB 的 JPG、PNG 或 WebP 图片');
 const image=crypto.randomUUID();const target=path.join(mediaRoot,image+'.webp');
 try{
  const processor=sharp(file.path,{limitInputPixels:40000000});
  if(!['jpeg','png','webp'].includes((await processor.metadata()).format))throw Error('format');
  await processor.rotate().resize(2000,1200,{fit:'inside',withoutEnlargement:true}).webp({quality:88}).toFile(target);
  return image;
 }catch{await fs.rm(target,{force:true});throw fail('图片无法读取，请使用 JPG、PNG 或 WebP 图片');}
}
async function removeImage(image) {if(image&&uuid.test(image))await fs.rm(path.join(mediaRoot,image+'.webp'),{force:true});}

module.exports.init=async({router,guard,auth,requireAdmin,wrap})=>{
 await fs.mkdir(mediaRoot,{recursive:true});
 let pending=Promise.resolve();
 const mutation=fn=>wrap((req,res)=>{const task=pending.then(()=>fn(req,res));pending=task.catch(()=>{});return task;});
 router.get('/api/maker/banners',...guard,wrap(async(req,res)=>{
  const config=await settings();res.set('Cache-Control','no-store').json({settings:config,items:config.enabled?(await all()).filter(r=>r.enabled==='1').map(exposed):[]});
 }));
 router.get('/api/maker/banners/:id/image',...guard,wrap(async(req,res)=>{
  const row=await existing(req.params.id);const config=await settings();
  if((!config.enabled||row.enabled!=='1')&&!await user.isAdministrator(req.uid))throw fail('图片不存在',404);
  if(!uuid.test(row.image))throw fail('图片不存在',404);
  res.set('Cache-Control','private, no-store').set('X-Content-Type-Options','nosniff').type('image/webp').sendFile(path.join(mediaRoot,row.image+'.webp'));
 }));
 router.get('/api/maker/manage/banners',...guard,requireAdmin,wrap(async(req,res)=>res.set('Cache-Control','no-store').json({items:(await all()).map(exposed),settings:await settings()})));
 router.put('/api/maker/manage/banner-settings',...auth,requireAdmin,mutation(async(req,res)=>{
  const {enabled,autoplay,interval}=req.body;
  if(typeof enabled!=='boolean'||typeof autoplay!=='boolean'||!Number.isInteger(interval)||interval<3||interval>20)throw fail('请设置 3–20 秒的轮播间隔');
  await db.setObject('maker:banner-settings',{enabled:enabled?'1':'0',autoplay:autoplay?'1':'0',interval});res.json({ok:true});
 }));
 router.post('/api/maker/manage/banners',...auth,requireAdmin,upload.single('image'),mutation(async(req,res)=>{
  if((await all()).length>=30)throw fail('最多保留 30 张轮播图，请先删除不再使用的广告');
  const values=validate(req.body);const image=await saveImage(req.file),id=crypto.randomUUID();
  try{await db.setObject('maker:banner:'+id,{...values,image,id,created:Date.now()});await db.sortedSetAdd('maker:banners',values.order,id);}catch(e){await removeImage(image);throw e;}
  res.status(201).json({id});
 }));
 router.put('/api/maker/manage/banners/:id',...auth,requireAdmin,upload.single('image'),mutation(async(req,res)=>{
  const row=await existing(req.params.id);const values=validate(req.body);const image=req.file?await saveImage(req.file):row.image;
  try{await db.setObject('maker:banner:'+row.id,{...values,image,updated:Date.now()});await db.sortedSetAdd('maker:banners',values.order,row.id);}catch(e){if(image!==row.image)await removeImage(image);throw e;}
  if(image!==row.image)await removeImage(row.image);res.json({ok:true});
 }));
 router.post('/api/maker/manage/banners/:id/reorder',...auth,requireAdmin,mutation(async(req,res)=>{
  await existing(req.params.id);if(!['up','down'].includes(req.body.direction))throw fail('排序方向无效');
  const rows=await all(),index=rows.findIndex(r=>r.id===req.params.id),next=index+(req.body.direction==='up'?-1:1);
  if(next<0||next>=rows.length)throw fail('已到列表边缘');
  [rows[index],rows[next]]=[rows[next],rows[index]];
  for(let i=0;i<rows.length;i++){await db.setObjectField('maker:banner:'+rows[i].id,'order',i+1);await db.sortedSetAdd('maker:banners',i+1,rows[i].id);}
  res.json({ok:true});
 }));
 router.delete('/api/maker/manage/banners/:id',...auth,requireAdmin,mutation(async(req,res)=>{
  const row=await existing(req.params.id);await db.sortedSetRemove('maker:banners',row.id);await db.delete('maker:banner:'+row.id);await removeImage(row.image);res.json({ok:true});
 }));
};
