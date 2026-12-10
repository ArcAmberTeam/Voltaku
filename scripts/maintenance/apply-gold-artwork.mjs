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
const seed=JSON.parse(fs.readFileSync(new URL('../../runtime/banner-seed.json',import.meta.url)));const banners=(await admin.data('/api/maker/manage/banners')).items;
const colors={'#e6eddb':'#f4efdf','#d3dfc4':'#e9dfc7','#6c8b54':'#a48a51','#dbe7c6':'#efe4c6','#cadbb0':'#e6d4a5','#b8ce98':'#d7bd80','#335b37':'#756036','#87a365':'#b99d61','#a8bd8d':'#ceba8e','#dbe8e4':'#f2ecdf','#5b8278':'#ad9056','#d3e2da':'#e9dcc0','#85ad9a':'#d5bb80','#4c8777':'#ae8c47','#3f7265':'#88703e','#689583':'#b69a60','#a9c3ac':'#e0cfa5','#8aa69c':'#bba67b','#496e5f':'#8c754b'};
const records=[];
for(let i=1;i<=2;i++){
 const file=new URL('../../plugins/nodebb-plugin-maker-resources/public/assets/cover-'+i+'.svg',import.meta.url),backup=new URL('../../runtime/theme-backup/cover-'+i+'.svg',import.meta.url);
 if(!fs.existsSync(backup))fs.copyFileSync(file,backup);
 const original=fs.readFileSync(backup,'utf8');const revised=original.replace(/#[0-9a-f]{6}/gi,c=>colors[c.toLowerCase()]||c);fs.writeFileSync(file,revised);
 const originalPng=await sharp(Buffer.from(original)).png().toBuffer(),newPng=await sharp(Buffer.from(revised)).png().toBuffer();
 const expectedBanner=await sharp(originalPng).rotate().resize(2000,1200,{fit:'inside',withoutEnlargement:true}).webp({quality:88}).toBuffer();
 const slide=banners.find(b=>b.id===seed.ids[i-1]);
 if(slide){const actual=Buffer.from(await(await admin.call(slide.imageUrl)).arrayBuffer());if(actual.equals(expectedBanner)){
 const body=new FormData();for(const key of ['title','caption','label','link','order','enabled','newTab','showText'])body.set(key,slide[key]);body.set('image',new Blob([newPng],{type:'image/png'}),'community-gold.png');await admin.data('/api/maker/manage/banners/'+slide.id,{method:'PUT',body});records.push('banner '+i+' recolored');}else records.push('banner '+i+' preserved: image differs from original');}
 const article=await admin.data('/api/maker/articles/'+i);if(article.coverId){
 const actual=Buffer.from(await(await admin.call('/api/maker/editor/cover/'+article.coverId)).arrayBuffer());const expected=await sharp(originalPng).rotate().resize(1800,1200,{fit:'inside',withoutEnlargement:true}).webp({quality:85}).toBuffer();
 if(actual.equals(expected)){const body=new FormData();body.set('cover',new Blob([newPng],{type:'image/png'}),'cover-gold.png');const image=await admin.data('/api/maker/editor/cover',{method:'POST',body},201);await admin.data('/api/maker/articles/'+i,json('PUT',{...article,coverId:image.id}));records.push('article '+i+' recolored');}else records.push('article '+i+' preserved: image differs from original');}
}
fs.writeFileSync(new URL('../../runtime/gold-artwork-result.json',import.meta.url),JSON.stringify(records,null,2));console.log(records);
