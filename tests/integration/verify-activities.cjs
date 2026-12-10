const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const origin = 'http://localhost:4567';
const endpoint = '/api/maker/manage/activities';
const timestamp = Date.now();
const offset = 8 * 60 * 60 * 1000;
const localTime = hours => new Date(timestamp + offset + hours * 60 * 60 * 1000).toISOString().slice(0, 16);
const payload = { title: '本机活动验证 ' + timestamp, summary: '活动时间与权限的临时验证。', content: '## 活动安排\n\n验证 Markdown 正文。', mode: 'online', location: '线上教室', registration: '/resources', start: localTime(24), end: localTime(26) };
const json = (method, data) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
class Client {
 cookie = '';
 csrf = '';
 async get(path, expected = 200, options = {}) {
  const response = await fetch(origin + path, { redirect:'manual', ...options, headers: { cookie:this.cookie, 'x-csrf-token':this.csrf, ...options.headers } });
  if (response.headers.getSetCookie().length) this.cookie=response.headers.getSetCookie().map(value=>value.split(';',1)[0]).join('; ');
  const body = response.headers.get('content-type')?.includes('json') ? await response.json() : await response.text();
  assert.equal(response.status, expected, `${path} status ${response.status}: ${typeof body==='object'?JSON.stringify(body):body.slice(0,150)}`);
  return body;
 }
 async login(username,password) {
  this.csrf=(await this.get('/api/config')).csrf_token;
  await this.get('/login',200,json('POST',{username,password}));
  this.csrf=(await this.get('/api/config')).csrf_token;
 }
}
const admin = new Client(), guest = new Client(), member = new Client();
const created = new Map();
async function create(data, status=201) {
 const record = await admin.get(endpoint,status,json('POST',data));
 if(status===201)created.set(record.id,record);
 return record;
}
async function update(record, action, fields={}, status=200) {
 const result = await admin.get(endpoint+'/'+record.id,status,json('PUT',{...fields,action,revision:record.revision}));
 if(status===200){if(action==='delete')created.delete(record.id);else created.set(record.id,result);}
 return result;
}
(async()=>{
 const {adminPassword}=JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../runtime/local-secrets.json'),'utf8'));
 await admin.login('admin',adminPassword);
 await guest.get('/activities');
 await guest.get(endpoint,403);
 const before=(await guest.get('/api/maker/activities')).items.map(x=>x.id);
 let uid;
 try {
  const username='act_qa_'+timestamp,password='Local-Activity-Verified-'+timestamp;
  const user=await admin.get('/api/v3/users',200,json('POST',{username,password}));uid=user.response.uid;
  await member.login(username,password);
  await member.get(endpoint,403);
  await member.get(endpoint,403,json('POST',{...payload,action:'publish'}));
  const invalidCsrf=json('POST',{...payload,action:'publish'});invalidCsrf.headers['x-csrf-token']='invalid';
  await admin.get(endpoint,403,invalidCsrf);
  await create({...payload,start:localTime(27),action:'publish'},400);
  await create({...payload,registration:'file:///private',action:'publish'},400);
  const draft=await create({...payload,start:'',end:'',action:'save'});
  assert.equal(draft.status,'draft');
  assert(!((await guest.get('/api/maker/activities')).items.some(x=>x.id===draft.id)));
  await guest.get('/activities/'+draft.id,404);
  const published=await update(draft,'publish',payload);assert.equal(published.status,'published');
  const second=await create({...payload,title:payload.title+' 进行中',start:localTime(-2),end:localTime(2),action:'publish'});
  const third=await create({...payload,title:payload.title+' 已结束',start:localTime(-6),end:localTime(-4),action:'publish'});
  const edited=await update(published,'save',{...payload,title:payload.title+' 已编辑'});
  await update(published,'unpublish',{},409);
  const item=await update(edited,'pin');assert(item.pinned);
  const listed=(await guest.get('/api/maker/activities')).items.filter(x=>created.has(x.id));
  assert.deepEqual(listed.map(x=>[x.id,x.phase]),[[item.id,'upcoming'],[second.id,'ongoing'],[third.id,'ended']]);
  assert(listed.every(x=>!Object.hasOwn(x,'content')&&!Object.hasOwn(x,'registration')&&!Object.hasOwn(x,'author')));
  const detail=await guest.get('/activities/'+item.id);
  const page=JSON.parse(detail.match(/<script id="editorial-state" type="application\/json">([^]*?)<\/script>/)[1]);
  assert.match(page.activity.html,/<h2[^>]*>活动安排<\/h2>/);
  assert.equal(page.activity.registration,'/resources');assert.equal(page.activity.startsAt,Date.parse(payload.start+'+08:00'));
  await update(item,'delete',{},409);
  const offline=await update(item,'unpublish');assert.equal(offline.status,'offline');
  await guest.get('/activities/'+item.id,404);
  assert(!((await guest.get('/api/maker/activities')).items.some(x=>x.id===item.id)));
  await update(offline,'delete');
  console.log('PASS: permissions, CSRF, date and link validation, draft isolation, Markdown, phase calculation, pinning, stale-write guard, edit, unpublish and delete.');
 } finally {
  for(let record of created.values()){
   try{if(record.status==='published')record=await update(record,'unpublish');await update(record,'delete');}catch(error){console.error('Could not remove test activity',record.id,error.message);process.exitCode=1;}
  }
  if(uid)await admin.get('/api/v3/users/'+uid,200,{method:'DELETE'});
 }
 assert.deepEqual((await guest.get('/api/maker/activities')).items.map(x=>x.id),before);
 for(const path of ['/feed','/resources','/manage?section=activities'])await (path.startsWith('/manage')?admin:guest).get(path);
 console.log('PASS: removed only temporary fixtures and verified forum, resource gallery and activity management routes.');
})().catch(error=>{console.error(error);process.exitCode=1;});
