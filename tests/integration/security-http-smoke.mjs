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



const admin=new Client();await admin.login('admin',secrets.adminPassword);const checks=[];
for(const url of ['/feed','/resources','/read/1','/topic/1','/categories','/write','/manage','/manage?section=banners','/manage?section=users']){let r=await admin.call(url);for(let redirect=0;redirect<5&&[301,302,303,307,308].includes(r.status);redirect++){const next=new URL(r.headers.get('location'),base);assert.equal(next.origin,base);r=await admin.call(next.pathname+next.search);}assert.equal(r.status,200,url);assert.match(r.headers.get('content-type'),/text\/html/);const body=await r.text();assert(body.length>500,url);checks.push(url);}
for(const asset of ['/plugins/nodebb-plugin-maker-resources/public/community.js','/plugins/nodebb-plugin-maker-resources/public/community.css','/plugins/nodebb-plugin-maker-resources/public/editorial.js','/plugins/nodebb-plugin-maker-resources/public/app.js']){let r=await admin.call(asset);for(let redirect=0;redirect<5&&[301,302,303,307,308].includes(r.status);redirect++){const next=new URL(r.headers.get('location'),base);assert.equal(next.origin,base);r=await admin.call(next.pathname+next.search);}assert.equal(r.status,200,asset);checks.push(asset);}
fs.writeFileSync(new URL('../../runtime/security-http-verification.json',import.meta.url),JSON.stringify({passed:true,timestamp:new Date().toISOString(),checks},null,2));console.log('PASS forum, resource gallery, reading/editor, native topics/categories, admin pages and static assets');
