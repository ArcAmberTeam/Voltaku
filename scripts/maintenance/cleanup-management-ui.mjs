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

const admin=new Client();await admin.login('admin',secrets.adminPassword);
const rows=(await admin.data('/api/maker/manage/categories')).items;
const row=rows.find(c=>c.cid===11&&c.name==='界面验证临时分区'&&c.description==='验证新建分区表单提交，完成后由测试脚本清理。');
if(row){await admin.data('/api/maker/manage/categories/'+row.cid,json('PUT',{...row,isSection:true,disabled:true}));await admin.data('/api/maker/manage/categories/'+row.cid,json('DELETE',{name:row.name}));}
console.log('UI test category cleaned; original categories retained.');
