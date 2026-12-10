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
const qName='editorial_qa_'+Date.now(),qPass=crypto.randomBytes(20).toString('base64url');const account=await admin.data('/api/v3/users',json('POST',{username:qName,password:qPass}));const uid=account.response.uid;
const png=await sharp({create:{width:640,height:360,channels:3,background:'#305f4d'}}).png().toBuffer();
async function upload(client,buffer=png,name='cover.png'){const body=new FormData();body.set('cover',new Blob([buffer],{type:'image/png'}),name);return client.data('/api/maker/editor/cover',{method:'POST',body},201);}
const payload={title:'图文功能集成验证临时帖',content:'## 验证正文\n\n这是一篇用于验证图文发布、封面和后台操作的临时帖子。\n\n> 可复现的测试记录。\n\n<script>alert(1)</script>\n\n[unsafe](javascript:alert(1))',summary:'用于验证封面、摘要与 Markdown 排版。',cid:7,coverStyle:'wide',showCover:true};
let tid,resourceId;
try{
 await member.login(qName,qPass);
 for(const path of ['/manage','/api/maker/manage/overview','/api/maker/manage/topics','/api/maker/manage/resources']){assert.equal((await member.call(path)).status,403);assert([302,403].includes((await guest.call(path)).status));}
 assert.equal((await member.call('/api/maker/manage/settings',json('PUT',{title:'越权',description:'',postQueue:false}))).status,403);
 assert.equal((await admin.call('/api/maker/manage/settings',{...json('PUT',{title:'CSRF',description:'',postQueue:false}),headers:{'Content-Type':'application/json','x-csrf-token':'wrong'}})).status,403);
 console.log('PASS admin page/API authorization and CSRF.');
 const cover=await upload(member);assert.equal((await guest.call(cover.url)).status,404);
 await member.data('/api/maker/editor/drafts/new',json('PUT',{...payload,coverId:cover.id}));
 assert.equal((await member.data('/api/maker/editor/drafts/new')).title,payload.title);
 assert.notEqual((await admin.data('/api/maker/editor/drafts/new')).title,payload.title);
 const preview=await member.data('/api/maker/editor/preview',json('POST',{content:payload.content}));assert(!/<script|href="javascript:/i.test(preview.html));
 console.log('PASS private drafts and unpublished covers; sanitized preview.');
 await new Promise(resolve=>setTimeout(resolve,11000));
 const published=await member.data('/api/maker/articles',json('POST',{...payload,coverId:cover.id}),201);tid=published.tid;
 const detail=await guest.data('/api/maker/articles/'+tid);assert.equal(detail.summary,payload.summary);assert.equal(detail.coverId,cover.id);assert(detail.html.includes('<h2>'));assert(!detail.canEdit);assert.equal((await guest.call(cover.url)).status,200);
 assert.deepEqual(await member.data('/api/maker/editor/drafts/new'),{});
 await member.data('/api/maker/articles/'+tid,json('PUT',{...payload,title:payload.title+' 已更新',coverId:cover.id,coverStyle:'side',showCover:false}));
 const edited=await guest.data('/api/maker/articles/'+tid);assert.equal(edited.coverStyle,'side');assert.equal(edited.showCover,false);
 assert.equal((await member.call('/api/maker/articles/1',json('PUT',payload))).status,403);
 console.log('PASS publish, cover visibility, metadata update and cross-author protection.');
 for(const action of ['feature','pin','lock'])await admin.data(`/api/maker/manage/topics/${tid}/${action}`,{method:'POST'});
 let rows=await admin.data('/api/maker/manage/topics?q='+encodeURIComponent(payload.title));assert(rows.items[0].featured&&rows.items[0].pinned&&rows.items[0].locked);
 await admin.data(`/api/maker/manage/topics/${tid}/delete`,{method:'POST'});assert.equal((await guest.call('/api/maker/articles/'+tid)).status,404);assert.equal((await guest.call(cover.url)).status,404);
 await admin.data(`/api/maker/manage/topics/${tid}/restore`,{method:'POST'});assert.equal((await guest.call('/api/maker/articles/'+tid)).status,200);
 for(const action of ['unfeature','unpin','unlock'])await admin.data(`/api/maker/manage/topics/${tid}/${action}`,{method:'POST'});
 console.log('PASS feature, pin, lock, delete/restore, and removed-cover privacy.');
 const form=new FormData();Object.entries({title:'运营后台资源恢复验证',description:'用于验证运营后台资源下架与恢复的临时测试数据。',type:'document',license:'CC0-1.0',version:'1.0.0'}).forEach(([k,v])=>form.set(k,v));form.set('files',new Blob(['resource restore test']),'test.txt');
 const created=await admin.data('/api/maker/resources',{method:'POST',body:form},201);resourceId=created.id;
 await admin.data(`/api/maker/manage/resources/${resourceId}/hide`,{method:'POST'});assert.equal((await guest.call('/api/maker/resources/'+resourceId)).status,404);
 await admin.data(`/api/maker/manage/resources/${resourceId}/restore`,{method:'POST'});assert.equal((await guest.call('/api/maker/resources/'+resourceId)).status,200);
 console.log('PASS resource moderation and restoration.');
 const settings=await admin.data('/api/maker/manage/overview');await admin.data('/api/maker/manage/settings',json('PUT',{title:settings.title,description:settings.description,postQueue:settings.postQueue}));
 fs.writeFileSync(new URL('../../runtime/editorial-verification.json',import.meta.url),JSON.stringify({passed:true,date:new Date().toISOString(),checks:['admin-authorization','CSRF','draft-persistence','draft-isolation','private-cover','sanitized-preview','member-publishing','cover-layout','author-permission','featured','pinned','locked','delete-restore','resource-restore','settings-save']},null,2));
}finally{
 if(resourceId)await admin.call(`/api/maker/manage/resources/${resourceId}/hide`,{method:'POST'});
 await admin.call(`/api/v3/users/${uid}`,{method:'DELETE'});
}
