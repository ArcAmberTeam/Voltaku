import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../../forum/package.json',import.meta.url));
const sharp=require('sharp');
const base='http://localhost:4567';
const secrets=JSON.parse(fs.readFileSync(new URL('../../runtime/local-secrets.json',import.meta.url)));
class Client{
 cookie='';csrf='';
 async call(path,options={}){const r=await fetch(base+path,{redirect:'manual',...options,headers:{cookie:this.cookie,'x-csrf-token':this.csrf,...options.headers}});if(r.headers.getSetCookie().length)this.cookie=r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');return r;}
 async login(name,password){let r=await this.call('/api/config');this.csrf=(await r.json()).csrf_token;r=await this.call('/login',json('POST',{username:name,password}));assert.equal(r.status,200);r=await this.call('/api/config');this.csrf=(await r.json()).csrf_token;}
 async data(path,options={},status=200){const r=await this.call(path,options);const d=await r.json();assert.equal(r.status,status,JSON.stringify(d));return d;}
}
const json=(method,body)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

const admin=new Client(),member=new Client(),guest=new Client();await admin.login('admin',secrets.adminPassword);
const original=await admin.data('/api/maker/manage/banners');const created=[];let uid;const checks=[];
const png=await sharp({create:{width:800,height:400,channels:3,background:'#497d65'}}).png().toBuffer();
const defaults={title:'轮播广告临时测试',caption:'验证广告管理和访问权限',label:'广告',link:'/resources',enabled:true,newTab:false,order:9990};
function multipart(values={},image=png){const form=new FormData();for(const [key,value]of Object.entries({...defaults,...values}))form.set(key,value);if(image)form.set('image',new Blob([image],{type:'image/png'}),'banner.png');return form;}
async function add(values={}){const r=await admin.data('/api/maker/manage/banners',{method:'POST',body:multipart(values)},201);created.push(r.id);return r.id;}
try{
 const name='banner_qa_'+Date.now(),password=crypto.randomBytes(20).toString('base64url');uid=(await admin.data('/api/v3/users',json('POST',{username:name,password}))).response.uid;await member.login(name,password);
 for(const client of [guest,member]){assert.equal((await client.call('/api/maker/manage/banners')).status,403);assert([302,403].includes((await client.call('/api/maker/manage/banners',{method:'POST',body:multipart()})).status));assert([302,403].includes((await client.call('/api/maker/manage/banner-settings',json('PUT',{enabled:false,autoplay:false,interval:6}))).status));}
 assert.equal((await admin.call('/api/maker/manage/banner-settings',{...json('PUT',{enabled:false,autoplay:false,interval:6}),headers:{'Content-Type':'application/json','x-csrf-token':'wrong'}})).status,403);
 checks.push('admin-only mutations and CSRF');
 for(const link of ['javascript:alert(1)','//example.com','https://name:password@example.com','/\\example.com'])await admin.data('/api/maker/manage/banners',{method:'POST',body:multipart({link})},400);
 await admin.data('/api/maker/manage/banners',{method:'POST',body:multipart({},Buffer.from('<svg onload="alert(1)"></svg>'))},400);
 await admin.data('/api/maker/manage/banners',{method:'POST',body:multipart({},null)},400);
 checks.push('unsafe URL and non-image uploads rejected');
 const a=await add(),b=await add({title:'第二张轮播测试',order:9991,link:'https://example.com/promo',newTab:true});
 await admin.data('/api/maker/manage/banner-settings',json('PUT',{enabled:true,autoplay:true,interval:3}));
 let publicData=await guest.data('/api/maker/banners');assert(publicData.items.some(x=>x.id===a));assert.equal(publicData.settings.interval,3);assert.equal(publicData.items.find(x=>x.id===b).newTab,true);
 const img=await guest.call('/api/maker/banners/'+a+'/image');assert.equal(img.status,200);assert(img.headers.get('content-type').includes('image/webp'));const bytes=Buffer.from(await img.arrayBuffer());
 await admin.data('/api/maker/manage/banners/'+b+'/reorder',json('POST',{direction:'up'}));publicData=await guest.data('/api/maker/banners');assert(publicData.items.findIndex(x=>x.id===b)<publicData.items.findIndex(x=>x.id===a));
 checks.push('public carousel data; external links; image transcoding; reorder');
 await admin.data('/api/maker/manage/banners/'+a,{method:'PUT',body:multipart({enabled:false,title:'已停用测试'},null)});assert(!(await guest.data('/api/maker/banners')).items.some(x=>x.id===a));assert.equal((await guest.call('/api/maker/banners/'+a+'/image')).status,404);assert.equal((await admin.call('/api/maker/banners/'+a+'/image')).status,200);
 const replacement=await sharp({create:{width:800,height:400,channels:3,background:'#b87140'}}).png().toBuffer();await admin.data('/api/maker/manage/banners/'+a,{method:'PUT',body:multipart({title:'更新图片测试'},replacement)});const replaced=Buffer.from(await (await guest.call('/api/maker/banners/'+a+'/image')).arrayBuffer());assert.notDeepEqual(replaced,bytes);
 checks.push('edit; replace image; disable and enable; hidden image protection');
 await admin.data('/api/maker/manage/banner-settings',json('PUT',{enabled:false,autoplay:false,interval:6}));assert.deepEqual((await guest.data('/api/maker/banners')).items,[]);assert.equal((await guest.call('/api/maker/banners/'+a+'/image')).status,404);
 await admin.data('/api/maker/manage/banner-settings',json('PUT',{enabled:true,autoplay:true,interval:1}),400);
 await admin.data('/api/maker/manage/banners/'+b,{method:'DELETE'});created.splice(created.indexOf(b),1);assert.equal((await guest.call('/api/maker/banners/'+b+'/image')).status,404);
 checks.push('global visibility; interval validation; deletion');
}finally{
 for(const id of created)await admin.data('/api/maker/manage/banners/'+id,{method:'DELETE'});
 for(const row of original.items)await admin.data('/api/maker/manage/banners/'+row.id,json('PUT',row));
 await admin.data('/api/maker/manage/banner-settings',json('PUT',original.settings));
 if(uid)await admin.data('/api/v3/users/'+uid,{method:'DELETE'});
}
assert.deepEqual(await admin.data('/api/maker/manage/banners'),original);
fs.writeFileSync(new URL('../../runtime/banner-verification.json',import.meta.url),JSON.stringify({passed:true,checks,timestamp:new Date().toISOString()},null,2));console.log('PASS '+checks.join('; '));
