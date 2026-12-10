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

const admin=new Client(),guest=new Client();await admin.login('admin',secrets.adminPassword);let id;
try{const body=new FormData();for(const [k,v]of Object.entries({title:'纯图片广告临时测试',showText:false,label:'广告',link:'',enabled:true,newTab:false,order:9999}))body.set(k,v);
const png=await sharp({create:{width:100,height:50,channels:3,background:'#326c58'}}).png().toBuffer();body.set('image',new Blob([png],{type:'image/png'}),'test.png');id=(await admin.data('/api/maker/manage/banners',{method:'POST',body},201)).id;
const item=(await guest.data('/api/maker/banners')).items.find(x=>x.id===id);assert.equal(item.showText,false);assert.equal(item.link,'');console.log('PASS image-only ad option and no-link display.');
}finally{if(id)await admin.data('/api/maker/manage/banners/'+id,{method:'DELETE'});}
