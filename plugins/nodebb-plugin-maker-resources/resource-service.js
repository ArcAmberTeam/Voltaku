'use strict';
const fs=require('node:fs/promises'),nativeFs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const core=p=>nodebb.require(p),db=core('./src/database'),user=core('./src/user'),topics=core('./src/topics'),posts=core('./src/posts'),api=core('./src/api'),privileges=core('./src/privileges'),events=core('./src/events'),nconf=core('nconf');
const sharp=core('sharp'),processModel=require('./model-processing');
const {formats,filterResources}=require('./resource-filters');
const root=path.resolve(nconf.get('base_dir'),'../runtime/resources');
const types={model:'模型库',project:'开源项目',code:'代码工具',document:'文档教程'};
const licenses=['CC0-1.0','CC-BY-4.0','CC-BY-SA-4.0','MIT','Apache-2.0','GPL-3.0','保留所有权利'];
const extensions=new Set('.stl .3mf .obj .step .stp .iges .blend .f3d .scad .zip .7z .tar .gz .pdf .md .txt .py .js .ts .json .ino .c .cpp .h .yaml .yml .csv .ipynb .kicad_pcb .kicad_sch'.split(' '));
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const text=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const locks=new Map();
async function locked(key,fn){const prior=locks.get(key)||Promise.resolve();const task=prior.catch(()=>{}).then(fn);locks.set(key,task);try{return await task;}finally{if(locks.get(key)===task)locks.delete(key);}}
const owner=async(row,uid)=>uid>0&&(Number(row.uid)===uid||await user.isAdministrator(uid));
const metadata=row=>Object.fromEntries(['title','description','summary','type','version','license','tags','source'].map(k=>[k,row[k]||'']));
function releases(row){return row.releases?JSON.parse(row.releases):[{id:'legacy',...metadata(row),files:JSON.parse(row.files||'[]'),coverFile:Number(row.cover)?'cover.webp':'',status:'approved',created:Number(row.timestamp),changelog:'初始版本',reviewReason:'',downloads:0}];}
function coverInfo(version){const model=version.files.find(f=>/\.(stl|3mf)$/i.test(f.name));const kind=version.coverFile?(version.coverKind||'manual'):!version.coverDisabled&&model?'auto':'none';return {kind,model,available:kind!=='none'};}
async function raw(id){if(!/^\d+$/.test(String(id)))throw fail('资源不存在',404);const row=await db.getObject('maker:resource:'+id);if(!row)throw fail('资源不存在',404);return row;}
async function publicAccess(row,uid){if(Number(row.hidden)||!row.tid)return false;const t=await topics.getTopicFields(row.tid,['tid','deleted','scheduled']);return !!t.tid&&!t.deleted&&!t.scheduled&&await privileges.topics.canRead(row.tid,uid);}
async function accessible(row,uid){const own=await owner(row,uid);if(!own&&!await publicAccess(row,uid))throw fail('资源不存在或没有访问权限',404);return {own,list:releases(row).filter(v=>own||v.status==='approved')};}
function selectRelease(row,list,releaseId) {
 const selected=releaseId?list.find(v=>v.id===releaseId):list.find(v=>v.id===row.currentRelease)||list.filter(v=>v.status==='approved').at(-1)||list.at(-1);if(!selected)throw fail('版本不可访问',404);
 return selected;
}
async function present(row,uid,releaseId,access,context){
 const {own,list}=access || await accessible(row,uid);
 const selected=selectRelease(row,list,releaseId);
 const cover=coverInfo(selected);
 const author=await user.getUserFields(row.uid,['username','userslug']);return {...metadata(selected),id:row.id,uid:row.uid,tid:row.tid||0,...author,cover:cover.available?1:0,coverKind:cover.kind,coverModel:selected.coverModel||cover.model?.name||'',formats:formats(selected.files),releaseId:selected.id,headReleaseId:list.at(-1)?.id,status:selected.status,hidden:!!Number(row.hidden),isOwner:own,isAdmin:context ? context.admin : uid>0&&await user.isAdministrator(uid),saved:context ? context.saved.has(String(row.id)) : uid>0&&await db.isSetMember('maker:saved:'+uid,row.id),timestamp:Number(row.timestamp),updated:Number(selected.created),downloads:Number(row.downloads)||0,files:selected.files,reviewReason:own?selected.reviewReason:'',changelog:selected.changelog,versions:list.map(v=>({id:v.id,version:v.version,status:v.status,created:v.created,changelog:v.changelog,downloads:Number(v.downloads)||0,reviewReason:own?v.reviewReason:''})),currentRelease:row.currentRelease||'legacy'};}
function validate(body){const data={title:text(body.title,120),description:text(body.description,20000),summary:text(body.summary,240),type:text(body.type,20),version:text(body.version,40)||'1.0.0',license:text(body.license,50),tags:text(body.tags,120),source:text(body.source,2048)};if(data.title.length<3||data.description.length<10)throw fail('标题至少 3 字，说明至少 10 字');if(!types[data.type]||!licenses.includes(data.license))throw fail('分类或许可证无效');if(!/^[\p{L}\p{N}._+\- ]{1,40}$/u.test(data.version))throw fail('版本号仅支持文字、数字、点、横线、下划线和加号');if(data.source){let url;try{url=new URL(data.source);}catch{throw fail('项目链接无效');}if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw fail('项目链接仅支持不带凭据的 HTTP/HTTPS 地址');data.source=url.href;}if(!data.summary)data.summary=data.description.slice(0,140);return data;}
function filePath(id,name){if(!/^\d+$/.test(String(id))||!(/^[a-f\d-]{36}(?:\.preview\.stl|\.cover\.webp|\.webp)?$/i.test(name)||name==='cover.webp'))throw fail('文件标识无效');return path.join(root,String(id),name);}
async function thumbnail(id,file,created=[]){return locked('thumbnail:'+id+':'+file.id,async()=>{
 const name=file.id+'.cover.webp',output=filePath(id,name);try{await fs.access(output);return name;}catch{}
 const geometry=filePath(id,file.id+'.preview.stl');await locked('preview:'+id+':'+file.id,async()=>{try{await fs.access(geometry);}catch{await processModel(filePath(id,file.id),geometry,path.extname(file.name).toLowerCase());}});
 const temporary=filePath(id,crypto.randomUUID()+'.webp');try{await processModel(geometry,temporary,'thumbnail');await fs.rename(temporary,output);created.push(output);return name;}finally{await fs.unlink(temporary).catch(()=>{});}
});}
async function hash(file){const h=crypto.createHash('sha256');for await(const chunk of nativeFs.createReadStream(file))h.update(chunk);return h.digest('hex');}
async function resourceCid(row){return Number(row?.tid?await topics.getTopicField(row.tid,'cid'):row?.cid||await db.getObjectField('maker:settings','resourceCid'));}
async function saveFiles(uploaded,id,created){const result=[];for(const file of uploaded){const name=path.basename(file.originalname.replace(/\\/g,'/')).replace(/[\x00-\x1f\x7f]/g,'').slice(0,180),ext=path.extname(name).toLowerCase();if(!extensions.has(ext)||!file.size)throw fail('文件为空或类型不支持：'+name);const fid=crypto.randomUUID(),target=filePath(id,fid);created.push(target);await fs.copyFile(file.path,target);const info={id:fid,name,size:file.size,sha256:await hash(target)};if(['.stl','.3mf'].includes(ext)){const output=filePath(id,fid+'.preview.stl');created.push(output);info.preview=await processModel(target,output,ext);}result.push(info);}return result;}
async function publish(row,version,caller){
 const cid=await resourceCid(row);
 if(await user.bans.isBanned(Number(row.uid))||!await privileges.categories.can('topics:create',cid,Number(row.uid)))throw fail('作者当前没有在此板块发布的权限',403);
 const content=`${version.description}\n\n---\n**资源类型：** ${types[version.type]} · **版本：** ${version.version} · **许可证：** ${version.license}\n\n[前往资源详情与版本下载](/resources/${row.id})`;
 if(!row.tid){const created=await topics.post({uid:Number(row.uid),cid,title:version.title,content,tags:[],fromQueue:await user.isAdministrator(caller.uid),ip:caller.ip});row.tid=created.topicData.tid;}else{
  const t=await topics.getTopicData(row.tid);if(!t||t.deleted||t.scheduled)throw fail('请先恢复关联讨论帖再发布版本',409);
  await api.posts.edit(caller,{pid:t.mainPid,title:version.title,content});
 }
 Object.assign(row,metadata(version),{files:JSON.stringify(version.files),cover:version.coverFile?1:0,coverFile:version.coverFile,currentRelease:version.id,updated:version.created});
}
async function persist(row,list){await db.setObject('maker:resource:'+row.id,{...row,releases:JSON.stringify(list)});}
async function reviewRequired(uid,cid,content){return !await user.isAdministrator(uid)&&((await db.getObjectField('maker:settings','resourceReviewRequired'))!=='0'||await posts.shouldQueue(uid,{cid,content}));}
async function audit(req,action,id,releaseId,reason){await events.log({type:'settings-change',uid:req.uid,ip:req.ip,action:'resource-'+action,resourceId:id,releaseId,reason});}
async function submit(req,res){
 const requestId=text(req.body.requestId,50);if(requestId&&!/^[a-f\d-]{36}$/i.test(requestId))throw fail('提交标识无效');
 return locked('submit:'+req.uid,()=>locked('resource:'+(req.params.id||'new:'+req.uid),async()=>{
  if(requestId){const old=await db.getObject(`maker:submission:${req.uid}:${requestId}`);if(old)return res.status(201).json(old);}
  let row=req.params.id?await raw(req.params.id):null;const isNew=!row;
  if(row&&!await owner(row,req.uid))throw fail('只能更新自己的资源',403);
  if(row&&Number(row.hidden))throw fail('请先恢复上架后再提交新版本',409);
  const list=row?releases(row):[],data=validate(req.body),cid=await resourceCid(row);
  if(!await privileges.categories.can('topics:create',cid,req.uid))throw fail('没有资源发布权限',403);
  if(list.some(v=>v.status==='pending'))throw fail('已有一个版本待审核，请先等待审核或撤回',409);
  if(list.length>=100)throw fail('每份资源最多保留 100 个版本');
  if(list.some(v=>v.version.toLowerCase()===data.version.toLowerCase()))throw fail('版本号已使用，请填写新的版本号',409);
  if(req.body.baseReleaseId&&req.body.baseReleaseId!==list.at(-1)?.id)throw fail('版本记录已变化，请刷新后重新提交',409);
  const uploads=(req.files||[]).filter(f=>f.fieldname==='files'),covers=(req.files||[]).filter(f=>f.fieldname==='cover');
  if(covers.length>1||uploads.length>8||(req.files||[]).some(f=>!['files','cover'].includes(f.fieldname)))throw fail('上传字段或文件数量无效');
  let keep=[];const previous=list.find(v=>v.id===row?.currentRelease)||list.filter(v=>v.status==='approved').at(-1)||list.at(-1);
  if(previous){let ids;try{ids=req.body.retainedIds?JSON.parse(req.body.retainedIds):previous.files.map(f=>f.id);}catch{throw fail('保留文件列表无效');}if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>!previous.files.some(f=>f.id===id)))throw fail('只能保留当前版本已有文件');keep=previous.files.filter(f=>ids.includes(f.id));}
  if(keep.length+uploads.length>8||keep.reduce((n,f)=>n+f.size,0)+uploads.reduce((n,f)=>n+f.size,0)>200*1024*1024)throw fail('每版本最多 8 个文件，总计 200 MB');
  if(!keep.length&&!uploads.length&&!data.source)throw fail('请提供文件或项目链接');
  const names=[...keep.map(f=>f.name.toLowerCase()),...uploads.map(f=>path.basename(f.originalname.replace(/\\/g,'/')).toLowerCase())];if(new Set(names).size!==names.length)throw fail('同一版本不能包含重名文件，请取消保留旧文件或重命名');
  const pending=await reviewRequired(req.uid,cid,data.description),now=Date.now();
  if(!row){const id=await db.incrObjectField('maker:settings','nextId');row={id,uid:req.uid,cid,tid:0,timestamp:now,updated:now,downloads:0,hidden:0,...data};}
  await fs.mkdir(path.join(root,String(row.id)),{recursive:true});const created=[];let committed=false;
  try{
   const files=[...keep,...await saveFiles(uploads,row.id,created)];let coverFile='',coverKind='none',coverDisabled=false,coverModel='';
   const mode=req.body.coverMode||(req.body.removeCover==='true'?'none':previous&&coverInfo(previous).kind==='manual'?'keep':'auto');
   if(!['auto','keep','none'].includes(mode))throw fail('封面方式无效');
   if(covers.length){if(covers[0].size>10*1024*1024)throw fail('封面最大 10 MB');const coverMeta=await sharp(covers[0].path,{limitInputPixels:40000000}).metadata();if(!['jpeg','png','webp'].includes(coverMeta.format))throw fail('封面仅支持 JPG、PNG 和 WebP 图片');coverFile=crypto.randomUUID()+'.webp';const target=filePath(row.id,coverFile);created.push(target);await sharp(covers[0].path,{limitInputPixels:40000000}).rotate().resize(1200,900,{fit:'inside',withoutEnlargement:true}).webp({quality:85}).toFile(target);coverKind='manual';}
   else if(mode==='keep'){if(!previous||!coverInfo(previous).available)throw fail('没有可以沿用的封面');coverFile=previous.coverFile||await thumbnail(row.id,coverInfo(previous).model,created);coverKind=coverInfo(previous).kind;coverModel=previous.coverModel||coverInfo(previous).model?.name||'';}
   else if(mode==='none'){coverDisabled=true;}
   else {const models=files.filter(f=>/\.(stl|3mf)$/i.test(f.name)),model=req.body.coverModel?models.find(f=>f.name===req.body.coverModel):models[0];if(req.body.coverModel&&!model)throw fail('封面模型必须来自当前版本的 STL 或 3MF 文件');if(model){coverFile=await thumbnail(row.id,model,created);coverKind='auto';coverModel=model.name;}}
   if(req.aborted||res.destroyed)throw fail('上传已取消');
   const version={id:crypto.randomUUID(),...data,files,coverFile,coverKind,coverDisabled,coverModel,created:now,status:pending?'pending':'approved',changelog:text(req.body.changelog,2000)||(isNew?'初始版本':'更新资源说明'),reviewReason:'',downloads:0};
   if(!pending)await publish(row,version,req);
   list.push(version);await persist(row,list);await db.sortedSetAdd('maker:resources',Number(row.timestamp),row.id);committed=true;
   const result={id:row.id,tid:row.tid||0,releaseId:version.id,status:version.status};if(requestId)await db.setObject(`maker:submission:${req.uid}:${requestId}`,result);
   await audit(req,'submit',row.id,version.id,version.changelog);res.status(isNew||req.method==='POST'?201:200).json(result);
  }finally{if(!committed)for(const target of created)await fs.unlink(target).catch(()=>{});}
 }));
}
function uploadMiddleware(){const multer=core('multer'),upload=multer({storage:multer.diskStorage({}),limits:{files:9,fields:20,parts:29,fileSize:100*1024*1024,fieldSize:30000},fileFilter:(req,file,cb)=>{file.originalname=Buffer.from(file.originalname,'latin1').toString('utf8');cb(null,true);}}).fields([{name:'files',maxCount:8},{name:'cover',maxCount:1}]);return (req,res,next)=>{const cleanup=()=>{const files=Array.isArray(req.files)?req.files:Object.values(req.files||{}).flat();for(const f of files)fs.unlink(f.path).catch(()=>{});};res.once('finish',cleanup);res.once('close',cleanup);upload(req,res,err=>{if(err)return res.status(err.code==='LIMIT_FILE_SIZE'?413:400).json({error:err.code==='LIMIT_FILE_SIZE'?'单个文件不能超过 100 MB':'上传失败，请检查文件数量和字段大小'});req.files=Object.values(req.files||{}).flat();next();});};}
module.exports.init=async({router,guard,auth,requireAdmin,wrap})=>{
 await fs.mkdir(root,{recursive:true});const multipart=uploadMiddleware();
 router.get('/api/maker/resource-config',...guard,wrap(async(req,res)=>res.json({reviewRequired:(await db.getObjectField('maker:settings','resourceReviewRequired'))!=='0',maxFiles:8,maxFileMB:100,maxTotalMB:200,maxFaces:500000})));
 router.put('/api/maker/manage/resource-policy',...auth,requireAdmin,wrap(async(req,res)=>{if(typeof req.body.reviewRequired!=='boolean')throw fail('审核设置无效');await db.setObjectField('maker:settings','resourceReviewRequired',req.body.reviewRequired?'1':'0');await audit(req,'policy',0,'',String(req.body.reviewRequired));res.json({ok:true});}));
 router.get('/api/maker/resources',...guard,wrap(async(req,res)=>{
  const mine=req.query.mine==='1';if(mine&&!req.uid)throw fail('请先登录',401);
  const [ids, savedIds, admin] = await Promise.all([
   db.getSortedSetRevRange('maker:resources',0,-1), req.uid>0 ? db.getSetMembers('maker:saved:'+req.uid) : [],
   req.uid>0 && user.isAdministrator(req.uid),
  ]);
  const context={admin,saved:new Set(savedIds.map(String))};
  const scoped=req.query.saved==='1' ? ids.filter(id=>context.saved.has(String(id))) : ids;
  const rows=(await db.getObjects(scoped.map(id=>'maker:resource:'+id))).filter(Boolean);
  const available=[];
  for(let offset=0;offset<rows.length;offset+=8){
   const group=await Promise.all(rows.slice(offset,offset+8).map(async row=>{
    const author=Number(row.uid)===req.uid;
    if(mine ? !author : !await publicAccess(row,req.uid))return null;
    const own=req.uid>0 && (author || admin);
    const list=releases(row).filter(v=>own || v.status==='approved');
    return present(row,req.uid,mine?list.at(-1)?.id:undefined,{own,list},context);
   }));
   available.push(...group.filter(Boolean));
  }
  const counts={all:available.length};for(const type of Object.keys(types))counts[type]=available.filter(r=>r.type===type).length;
  const filtered=filterResources(available,req.query),total=filtered.items.length,pages=Math.max(1,Math.ceil(total/18)),page=Math.min(pages,Math.max(1,parseInt(req.query.page)||1));
  const items=filtered.items.slice((page-1)*18,page*18);
  const cards=req.query.view==='cards' ? items.map(row=>{
   const {id,releaseId,cover,coverKind,coverModel,title,summary,type,version,formats,tags,username,userslug,saved,downloads,status,hidden}=row;
   return {id,releaseId,cover,coverKind,coverModel,title,summary,type,version,formats,tags,username,userslug,saved,downloads,status,hidden};
  }) : items;
  res.json({items:cards,counts,facets:filtered.facets,total,page,pages});
 }));
 router.get('/api/maker/resources/:id',...guard,wrap(async(req,res)=>res.json(await present(await raw(req.params.id),req.uid,req.query.release))));
 router.get('/api/maker/resources/:id/cover',...guard,wrap(async(req,res)=>{const row=await raw(req.params.id),{list}=await accessible(row,req.uid),version=selectRelease(row,list,req.query.release);const info=coverInfo(version);if(!info.available)throw fail('没有封面',404);const cover=version.coverFile||await thumbnail(row.id,info.model);res.type('image/webp').sendFile(filePath(row.id,cover));}));
 async function download(req,res,preview=false){const row=await raw(req.params.id),{list}=await accessible(row,req.uid);const version=req.params.rid?list.find(v=>v.id===req.params.rid):list.find(v=>v.files.some(f=>f.id===req.params.fileId));const file=version?.files.find(f=>f.id===req.params.fileId);if(!file)throw fail('文件不可访问',404);
  if(preview){const ext=path.extname(file.name).toLowerCase();if(!['.stl','.3mf'].includes(ext))throw fail('该格式暂不支持在线预览',422);const output=filePath(row.id,file.id+'.preview.stl');await locked('preview:'+row.id+':'+file.id,async()=>{try{await fs.access(output);}catch{await processModel(filePath(row.id,file.id),output,ext);}});res.type('application/octet-stream').sendFile(output);return;}
  if(file.sha256)res.set('X-File-SHA256',file.sha256);res.download(filePath(row.id,file.id),file.name,err=>{if(!err&&req.method==='GET'&&!req.headers.range)countDownload(row.id,version.id).catch(()=>{});else if(err&&!res.headersSent)res.status(404).end();});
 }
 router.get('/api/maker/resources/:id/files/:fileId',...guard,wrap(download));
 router.get('/api/maker/resources/:id/versions/:rid/files/:fileId',...guard,wrap(download));
 router.get('/api/maker/resources/:id/versions/:rid/files/:fileId/preview',...guard,wrap((req,res)=>download(req,res,true)));
 router.get('/api/maker/resources/:id/versions/:rid/download',...guard,wrap(async(req,res)=>{const row=await raw(req.params.id),{list}=await accessible(row,req.uid),version=list.find(v=>v.id===req.params.rid);if(!version||!version.files.length)throw fail('此版本没有可下载文件',404);for(const f of version.files)await fs.access(filePath(row.id,f.id));const {ZipArchive}=core('archiver'),zip=new ZipArchive({zlib:{level:6}});res.attachment(`resource-${row.id}-${version.version.replace(/[^a-z\d._-]/gi,'_')}.zip`);zip.on('error',()=>res.destroy());res.once('close',()=>zip.abort());res.once('finish',()=>{if(req.method==='GET')countDownload(row.id,version.id).catch(()=>{});});zip.pipe(res);for(const f of version.files)zip.file(filePath(row.id,f.id),{name:f.name});await zip.finalize();}));
 router.post('/api/maker/resources',...auth,multipart,wrap(submit));
 router.post('/api/maker/resources/:id/versions',...auth,multipart,wrap(submit));
 router.put('/api/maker/resources/:id',...auth,wrap(submit));
 router.post('/api/maker/resources/:id/save',...auth,wrap(async(req,res)=>{const row=await raw(req.params.id);await accessible(row,req.uid);const key='maker:saved:'+req.uid,saved=await db.isSetMember(key,row.id);await db[saved?'setRemove':'setAdd'](key,row.id);res.json({saved:!saved});}));
 router.post('/api/maker/resources/:id/versions/:rid/withdraw',...auth,wrap(async(req,res)=>locked('resource:'+req.params.id,async()=>{const row=await raw(req.params.id);if(!await owner(row,req.uid))throw fail('只能撤回自己的版本',403);const list=releases(row),v=list.find(v=>v.id===req.params.rid);if(!v||v.status!=='pending')throw fail('仅待审核版本可以撤回',409);v.status='withdrawn';v.reviewReason='作者撤回';await persist(row,list);await audit(req,'withdraw',row.id,v.id,'作者撤回');res.json({ok:true});})));
 router.delete('/api/maker/resources/:id',...auth,wrap(async(req,res)=>{const row=await raw(req.params.id);if(!await owner(row,req.uid))throw fail('只能下架自己的资源',403);await moderateResource(req,res,'hide');}));
 router.get('/api/maker/manage/resources',...guard,requireAdmin,wrap(async(req,res)=>{const ids=await db.getSortedSetRevRange('maker:resources',0,-1);let rows=(await db.getObjects(ids.map(id=>'maker:resource:'+id))).filter(Boolean);const q=text(req.query.q,100).toLowerCase();const items=[];for(const row of rows){const vs=releases(row),available=await publicAccess(row,req.uid),pending=vs.filter(v=>v.status==='pending').length;if(q&&!String(row.title).toLowerCase().includes(q))continue;const status=req.query.status||'active';if(status==='pending'&&!pending||status==='active'&&!available||status==='hidden'&&(available||pending))continue;items.push({id:row.id,title:row.title,version:row.version,timestamp:row.timestamp,author:await user.getUserField(row.uid,'username'),available,hidden:!!Number(row.hidden),pending,versions:vs.map(v=>({id:v.id,version:v.version,status:v.status,changelog:v.changelog,created:v.created,reviewReason:v.reviewReason})),});}const total=items.length,page=Math.max(1,parseInt(req.query.page)||1);res.json({items:items.slice((page-1)*20,page*20),total,page,pages:Math.ceil(total/20)});}));
 router.post('/api/maker/manage/resources/:id/versions/:rid/:action',...auth,requireAdmin,wrap(async(req,res)=>locked('resource:'+req.params.id,async()=>{const row=await raw(req.params.id),list=releases(row),v=list.find(v=>v.id===req.params.rid),action=req.params.action,reason=text(req.body.reason,1000);if(!v||v.status!=='pending')throw fail('该版本已经处理，请刷新',409);if(!['approve','reject'].includes(action))throw fail('审核操作无效');if(reason.length<2)throw fail('请填写至少 2 字的审核意见');if(action==='approve'){if(Number(row.hidden))throw fail('请先恢复资源后审核',409);await publish(row,v,req);}v.status=action==='approve'?'approved':'rejected';v.reviewReason=reason;v.reviewedAt=Date.now();v.reviewer=req.uid;await persist(row,list);await audit(req,action,row.id,v.id,reason);res.json({ok:true});})));
 router.post('/api/maker/manage/resources/:id/:action',...auth,requireAdmin,wrap((req,res)=>moderateResource(req,res,req.params.action)));
};
async function countDownload(id,rid){await locked('resource:'+id,async()=>{const row=await raw(id),list=releases(row),version=list.find(v=>v.id===rid);if(version)version.downloads=(Number(version.downloads)||0)+1;row.downloads=(Number(row.downloads)||0)+1;await persist(row,list);});}
async function moderateResource(req,res,action){await locked('resource:'+req.params.id,async()=>{const row=await raw(req.params.id);if(!['hide','restore'].includes(action))throw fail('操作无效');if(row.tid){const topic=await topics.getTopicData(row.tid);if(!topic)throw fail('关联帖子已永久删除',409);if(action==='hide'&&!topic.deleted)await api.topics.delete(req,{tids:[row.tid]});if(action==='restore'&&topic.deleted)await api.topics.restore(req,{tids:[row.tid]});}await db.setObjectField('maker:resource:'+row.id,'hidden',action==='hide'?1:0);await audit(req,action,row.id,'','');res.json({ok:true});});}
module.exports.stats=async()=>{const rows=(await db.getObjects((await db.getSortedSetRange('maker:resources',0,-1)).map(id=>'maker:resource:'+id))).filter(Boolean);let pending=0;for(const row of rows)pending+=releases(row).filter(v=>v.status==='pending').length;return {pending};};
