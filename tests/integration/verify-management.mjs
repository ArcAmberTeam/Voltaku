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
const before=await admin.data('/api/maker/manage/categories');
const defaults={name:'板块管理测试 '+Date.now(),description:'用于验证多级板块管理的临时数据',parentCid:0,order:100,icon:'fa-folder',bgColor:'#326c58',color:'#ffffff',isSection:false,disabled:false};
const created=[];let tid,uid;const passed=[];
async function make(values){const r=await admin.data('/api/maker/manage/categories',json('POST',{...defaults,...values}),201);created.push(r.cid);return r.cid;}
async function get(cid){return (await admin.data('/api/maker/manage/categories')).items.find(c=>c.cid===cid);}
async function update(cid,values,status=200){const row=await get(cid);return admin.data('/api/maker/manage/categories/'+cid,json('PUT',{...row,isSection:!!row.isSection,disabled:!!row.disabled,...values}),status);}
try{
 const qName='structure_qa_'+Date.now(),qPass=crypto.randomBytes(20).toString('base64url');uid=(await admin.data('/api/v3/users',json('POST',{username:qName,password:qPass}))).response.uid;await member.login(qName,qPass);
 for(const client of [guest,member]){assert.equal((await client.call('/api/maker/manage/categories')).status,403);assert([302,403].includes((await client.call('/api/maker/manage/categories',json('POST',defaults))).status));assert([302,403].includes((await client.call('/api/maker/manage/resource-category',json('PUT',{cid:6}))).status));}
 assert.equal((await admin.call('/api/maker/manage/categories',{...json('POST',defaults),headers:{'Content-Type':'application/json','x-csrf-token':'bad'}})).status,403);
 passed.push('admin-only access and CSRF');
 const section=await make({name:'临时测试分区',isSection:true}),a=await make({name:'临时测试子板块 A',parentCid:section,order:1}),b=await make({name:'临时测试子板块 B',parentCid:section,order:2});
 assert.equal((await get(a)).depth,1);assert.equal((await get(section)).isSection,1);
 await update(section,{parentCid:a},400);await update(a,{parentCid:a},400);await update(a,{parentCid:999999},404);
 await update(a,{name:'已编辑的测试子板块 A',description:'验证说明和颜色',bgColor:'#123456'});assert.equal((await get(a)).bgColor,'#123456');
 await admin.data('/api/maker/manage/categories/'+b+'/reorder',json('POST',{direction:'up'}));assert.equal((await get(b)).order,1);assert.equal((await get(a)).order,2);
 const writable=await admin.data('/api/maker/editor/categories?write=1');assert(!writable.some(c=>c.cid===section));assert(writable.some(c=>c.cid===a));
 await update(a,{disabled:true});assert(!(await guest.data('/api/maker/editor/categories')).some(c=>c.cid===a));await update(a,{disabled:false});
 passed.push('create/edit/hierarchy/cycle prevention/sibling order/disable and restore');
 const article={title:'分区汇总与移动验证临时帖子',content:'这是一篇用于验证分区聚合和帖子移动的临时测试内容。',cid:a,coverStyle:'none',showCover:false,summary:'临时测试'};
 tid=(await admin.data('/api/maker/articles',json('POST',article),201)).tid;
 assert((await guest.data('/api/maker/articles?cid='+section)).items.some(t=>t.tid===tid));
 assert.equal((await get(a)).topic_count,1);await update(a,{isSection:true},400);
 await admin.data('/api/maker/articles',json('POST',{...article,cid:section}),400);
 await admin.data('/api/maker/manage/topics/'+tid+'/move-category',json('POST',{cid:b}));assert.equal((await admin.data('/api/maker/articles/'+tid)).cid,b);
 await admin.data('/api/maker/manage/topics/'+tid+'/move-category',json('POST',{cid:section}),400);
 assert.equal((await member.call('/api/maker/manage/topics/'+tid+'/move-category',json('POST',{cid:a}))).status,403);
 passed.push('section aggregate feed; valid posting targets; move topic');
 await admin.data('/api/maker/manage/resource-category',json('PUT',{cid:b}));assert.equal((await admin.data('/api/maker/manage/categories')).resourceCid,b);await update(b,{disabled:true},400);await update(b,{isSection:true},400);
 await admin.data('/api/maker/manage/resource-category',json('PUT',{cid:before.resourceCid}));
 passed.push('resource destination selection and protection');
 await update(section,{disabled:true});await admin.data('/api/maker/manage/categories/'+section,json('DELETE',{name:(await get(section)).name}),409);
 await update(b,{disabled:true});await admin.data('/api/maker/manage/categories/'+b,json('DELETE',{name:(await get(b)).name}),409);
 await update(a,{disabled:true});await admin.data('/api/maker/manage/categories/'+a,json('DELETE',{name:'wrong'}),400);
 passed.push('nonempty category deletion blocked; typed confirmation');
 console.log('PASS '+passed.join('; '));
}finally{
 await admin.data('/api/maker/manage/resource-category',json('PUT',{cid:before.resourceCid}));
 if(tid)await admin.data('/api/v3/topics/'+tid,{method:'DELETE'});
 for(const cid of created.reverse()){const row=await get(cid);if(row){await update(cid,{disabled:true});await admin.data('/api/maker/manage/categories/'+cid,json('DELETE',{name:row.name}));}}
 if(uid)await admin.data('/api/v3/users/'+uid,{method:'DELETE'});
}
const after=await admin.data('/api/maker/manage/categories');assert.deepEqual(after.items.map(c=>[c.cid,c.parentCid,c.name]),before.items.map(c=>[c.cid,c.parentCid,c.name]));
fs.writeFileSync(new URL('../../runtime/management-verification.json',import.meta.url),JSON.stringify({passed:true,timestamp:new Date().toISOString(),checks:passed,cleanup:'temporary categories, topic and account removed; original structure preserved'},null,2));
console.log('PASS cleanup and original community structure preserved.');
