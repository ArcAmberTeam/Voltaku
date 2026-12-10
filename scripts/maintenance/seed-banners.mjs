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
if((await admin.data('/api/maker/manage/banners')).items.length===0){
 const ids=[];
 for(const [file,title,caption,link,order]of [['cover-1.svg','从想法，到共同创造','记录探索过程，与同好一起把想法变成作品。','/read/1',1],['cover-2.svg','发现可复用的创客资源','模型、开源项目、代码与文档，从这里开始动手。','/resources',2]]){
 const body=new FormData();for(const [k,v]of Object.entries({title,caption,link,order,label:'社区推荐',enabled:true,newTab:false}))body.set(k,v);
 const png=await sharp(fs.readFileSync(new URL('../../plugins/nodebb-plugin-maker-resources/public/assets/'+file,import.meta.url))).png().toBuffer();body.set('image',new Blob([png],{type:'image/png'}),'community-banner.png');
 ids.push((await admin.data('/api/maker/manage/banners',{method:'POST',body},201)).id);
 }
 fs.writeFileSync(new URL('../../runtime/banner-seed.json',import.meta.url),JSON.stringify({ids,created:new Date().toISOString()},null,2));console.log('Seeded 2 editable community banners.');
}else console.log('Existing banners retained.');
