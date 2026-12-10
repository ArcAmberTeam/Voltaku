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

const admin=new Client();await admin.login('admin',secrets.adminPassword);const seed=JSON.parse(fs.readFileSync(new URL('../../runtime/banner-seed.json',import.meta.url)));const slide=(await admin.data('/api/maker/manage/banners')).items.find(b=>b.id===seed.ids[0]);
if(slide){const source=fs.readFileSync(new URL('../../plugins/nodebb-plugin-maker-resources/public/assets/cover-1.svg',import.meta.url),'utf8');const png=await sharp(Buffer.from(source)).png().toBuffer();const expected=await sharp(png).rotate().resize(2000,1200,{fit:'inside',withoutEnlargement:true}).webp({quality:88}).toBuffer();const actual=Buffer.from(await(await admin.call(slide.imageUrl)).arrayBuffer());
if(actual.equals(expected)){const revised=source.replace(/<text x="90" y="525"[^>]*>[^<]*<\/text>/,'');const image=await sharp(Buffer.from(revised)).png().toBuffer();const body=new FormData();for(const key of ['title','caption','label','link','order','enabled','newTab','showText'])body.set(key,slide[key]);body.set('image',new Blob([image],{type:'image/png'}),'banner-gold.png');await admin.data('/api/maker/manage/banners/'+slide.id,{method:'PUT',body});console.log('Removed overlapping decorative text from the original banner illustration.');}}
