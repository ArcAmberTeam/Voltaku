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



const admin=new Client();await admin.login('admin',secrets.adminPassword);const known=new Map([[6,'structure_qa_1794832702525'],[7,'banner_qa_1794834507339'],[8,'member_qa_1795193780029'],[9,'member_qa_1795193798144'],[11,'structure_qa_1795194033211']]);const rows=await admin.data('/api/maker/manage/users');let count=0;
for(const u of rows.items){if(known.get(u.uid)===u.username){assert(!u.isAdmin&&u.postcount===0);await admin.data('/api/v3/users/'+u.uid,{method:'DELETE'});assert.equal((await admin.call('/api/v3/users/'+u.uid,{method:'HEAD'})).status,404);count++;}}
console.log('Removed '+count+' empty accounts created by the verification scripts.');
