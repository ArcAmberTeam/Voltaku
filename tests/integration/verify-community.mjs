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


const passed=[];const admin=new Client(),member=new Client(),guest=new Client();let uid;
await admin.login('admin',secrets.adminPassword);
const name='member_qa_'+Date.now(),password=crypto.randomBytes(20).toString('base64url');
try{
 uid=(await admin.data('/api/v3/users',json('POST',{username:name,password}))).response.uid;await member.login(name,password);
 for(const client of [guest,member]){assert.equal((await client.call('/api/maker/manage/users')).status,403);assert([302,403].includes((await client.call('/api/maker/manage/users/'+uid+'/ban',json('POST',{days:7,reason:'测试权限'}))).status));}passed.push('guests and ordinary members denied member administration');
 assert.equal((await admin.call('/api/maker/manage/users/'+uid+'/ban',{...json('POST',{days:7,reason:'测试 CSRF'}),headers:{'content-type':'application/json','x-csrf-token':'wrong'}})).status,403);passed.push('CSRF blocks member mutations');
 const list=await admin.data('/api/maker/manage/users?q='+name);assert.equal(list.items.length,1);assert.equal(list.items[0].uid,uid);assert(!('email' in list.items[0])&&!('password' in list.items[0]));assert.equal((await admin.data('/api/maker/manage/users?q='+uid)).items[0].uid,uid);passed.push('username/UID lookup and explicit safe fields');
 const root=(await admin.data('/api/maker/manage/users?q=admin')).items.find(u=>u.username==='admin');await admin.data('/api/maker/manage/users/'+root.uid+'/ban',json('POST',{reason:'self test',days:7}),403);
 await admin.data('/api/maker/manage/users/'+uid+'/ban',json('POST',{reason:'x',days:7}),400);await admin.data('/api/maker/manage/users/'+uid+'/ban',json('POST',{reason:'测试日期',days:99}),400);passed.push('protected administrator and invalid reason/duration rejected');
 await admin.data('/api/maker/manage/users/'+uid+'/revoke',json('POST',{reason:'测试撤销会话'}));{const response=await member.call('/api/maker/editor/drafts/new');assert([302,401,403].includes(response.status),'private draft response '+response.status)};await member.login(name,password);passed.push('revoked session can no longer access private drafts');
 await admin.data('/api/maker/manage/users/'+uid+'/ban',json('POST',{reason:'临时封禁测试',days:1}));const banned=(await admin.data('/api/maker/manage/users?status=banned&q='+name)).items[0];assert.equal(Number(banned.banned),1);assert(Number(banned['banned:expire'])>Date.now());{const response=await member.call('/api/maker/editor/drafts/new');assert([302,401,403].includes(response.status),'private draft response '+response.status)};
 await admin.data('/api/maker/manage/users/'+uid+'/ban',json('POST',{reason:'重复封禁',days:1}),409);await admin.data('/api/maker/manage/users/'+uid+'/unban',json('POST',{reason:'测试完成恢复'}));await member.login(name,password);assert.equal((await member.call('/api/maker/editor/drafts/new')).status,200);passed.push('timed ban revokes login, duplicate blocked, unban restores access');
 for(const route of ['/feed','/api/maker/articles','/api/maker/manage/users']){const r=await admin.call(route);assert.match(r.headers.get('cache-control'),/no-store/);assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'self'/);}passed.push('private caching, MIME and framing headers');
 for(const sort of ['activity','newest','popular','unanswered']){const data=await guest.data('/api/maker/articles?sort='+sort);if(sort==='unanswered')assert(data.items.every(t=>t.postcount<=1));assert(data.items.every(t=>Number.isFinite(t.lastposttime)));}passed.push('forum sorting and unanswered filters');
 const {limiter}=require('../plugins/nodebb-plugin-maker-resources/security');let time=0,accepted=0,status=0,headers={};const limit=limiter({limit:2,windowMs:1000,now:()=>time});const req={ip:'test'},res={set(k,v){headers[k]=v;return this},status(s){status=s;return this},json(){}};limit(req,res,()=>accepted++);limit(req,res,()=>accepted++);limit(req,res,()=>accepted++);assert.equal(accepted,2);assert.equal(status,429);assert.equal(headers['Retry-After'],'1');time=1001;limit(req,res,()=>accepted++);assert.equal(accepted,3);passed.push('rate limit denies excess requests and recovers after expiry');
}finally{if(uid)await admin.data('/api/v3/users/'+uid,{method:'DELETE'});}
fs.writeFileSync(new URL('../../runtime/community-verification.json',import.meta.url),JSON.stringify({passed:true,timestamp:new Date().toISOString(),checks:passed,cleanup:'temporary member deleted'},null,2));console.log(passed);
