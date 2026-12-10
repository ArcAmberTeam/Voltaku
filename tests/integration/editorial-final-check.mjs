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
const initial=await admin.data('/api/maker/articles/1');
await admin.data('/api/maker/articles/1?view=1');
const first=await admin.data('/api/maker/articles/1');
assert.equal(Number(first.viewcount),Number(initial.viewcount)+1);
await admin.data('/api/maker/articles/1?view=1');
assert.equal(Number((await admin.data('/api/maker/articles/1')).viewcount),Number(first.viewcount));
const overview=await admin.data('/api/maker/manage/overview');
const list=await admin.data('/api/maker/manage/topics');assert.equal(overview.topics,list.total);
const resources=await admin.data('/api/maker/manage/resources');assert.equal(overview.resources,resources.total);
const article=await admin.data('/api/maker/articles/3');assert(!article.summary.includes('-----'));
const draft=await admin.data('/api/maker/editor/drafts/new');
if(draft.title==='图文编辑器界面验证（临时草稿）')await admin.data('/api/maker/editor/drafts/new',{method:'DELETE'});
assert.equal((await admin.call('/resources')).status,200);
assert.equal((await admin.call('/post-queue')).status,200);
console.log('PASS reading views deduplicate; active dashboard counts; clean excerpts; resource page; moderation queue; UI test draft cleaned.');
fs.writeFileSync(new URL('../../runtime/editorial-final-check.json',import.meta.url),JSON.stringify({passed:true,timestamp:new Date().toISOString(),topics:overview.topics,resources:overview.resources},null,2));
