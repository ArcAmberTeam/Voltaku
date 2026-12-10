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
const [banners,cats,overview,articles,resources,users]=await Promise.all(['/api/maker/manage/banners','/api/maker/manage/categories','/api/maker/manage/overview','/api/maker/articles','/api/maker/resources','/api/maker/manage/users'].map(p=>admin.data(p)));
const pick=(row,keys)=>Object.fromEntries(keys.map(k=>[k,row[k]]));
const hashes=await Promise.all(banners.items.map(async b=>[b.id,crypto.createHash('sha256').update(Buffer.from(await (await admin.call(b.imageUrl)).arrayBuffer())).digest('hex')]));
const state={banners,hashes,categories:cats.items.map(c=>pick(c,['cid','name','parentCid','disabled','isSection','order'])),resourceCid:cats.resourceCid,settings:pick(overview,['title','description','postQueue']),articles:articles.items.map(t=>pick(t,['tid','cid','title','summary','coverId','coverStyle','featured','pinned','locked'])),resources:resources.items.map(r=>pick(r,['id','title','type','description','version','license'])),users:users.items.map(u=>pick(u,['uid','username','isAdmin','banned']))};
const file=new URL('../../runtime/security-state-before.json',import.meta.url);if(process.argv[2]==='snapshot'){fs.writeFileSync(file,JSON.stringify(state,null,2));console.log('Saved existing community content/settings snapshot');}else{assert.deepEqual(state,JSON.parse(fs.readFileSync(file,'utf8')));fs.writeFileSync(new URL('../../runtime/security-state-verification.json',import.meta.url),JSON.stringify({passed:true,timestamp:new Date().toISOString(),checks:['existing banners, images and exact ordering','category structure and resource destination','site settings','existing public articles and cover metadata','public resources','existing members and account states']},null,2));console.log('PASS existing content, banner image hashes, order, settings and members preserved');}
