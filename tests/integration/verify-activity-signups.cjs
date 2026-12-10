const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const origin = 'http://localhost:4567';
const endpoint = '/api/maker/manage/activities';
const now = Date.now(), hour = 3600000;
const beijing = hours => new Date(now + (8 + hours) * hour).toISOString().slice(0, 16);
const payload = {
 title: '站内报名回归验证 ' + now, summary: '用于核对报名权限、容量和截止时间。', content: '## 活动安排',
 mode: 'online', location: '', registration: '/resources', start: beijing(10), end: beijing(12),
 signupEnabled: true, signupCapacity: 1, signupDeadline: beijing(5),
};
const json = (method, body) => ({method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
class Client {
 cookie = ''; csrf = '';
 async call(path, options = {}) {
  const response = await fetch(origin + path, {redirect:'manual', ...options, headers:{cookie:this.cookie, 'x-csrf-token':this.csrf, ...options.headers}});
  if (response.headers.getSetCookie().length) this.cookie = response.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
  return response;
 }
 async data(path, status = 200, options) {
  const response = await this.call(path, options);
  const content = response.headers.get('content-type')?.includes('json') ? await response.json() : await response.text();
  assert.equal(response.status, status, `${path}: ${response.status} ${typeof content === 'string' ? content.slice(0,120) : JSON.stringify(content)}`);
  return content;
 }
 async login(username, password) {
  this.csrf = (await this.data('/api/config')).csrf_token;
  await this.data('/login', 200, json('POST', {username, password}));
  this.csrf = (await this.data('/api/config')).csrf_token;
 }
}

(async()=>{
 const admin = new Client(), guest = new Client();
 const {adminPassword} = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../runtime/local-secrets.json'),'utf8'));
 await admin.login('admin', adminPassword);
 if (process.argv.includes('--prepare-ui')) {
  const fixture=await admin.data(endpoint,201,json('POST',{...payload,title:'本机站内报名界面验证 '+now,action:'publish'}));
  fs.writeFileSync(path.resolve(__dirname, '../../runtime/signup-ui-fixture.json'),JSON.stringify({id:fixture.id,title:fixture.title}));
  console.log('/activities/'+fixture.id);
  return;
 }
 if (process.argv.includes('--cleanup-ui')) {
  const fixture=JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../runtime/signup-ui-fixture.json'),'utf8'));
  const url=endpoint+'/'+fixture.id;
  let activity=await admin.data(url);
  assert.equal(activity.title,fixture.title);assert(activity.title.startsWith('本机站内报名界面验证 '));
  if(activity.status==='published')activity=await admin.data(url,200,json('PUT',{action:'unpublish',revision:activity.revision}));
  await admin.data(url,200,json('PUT',{action:'delete',revision:activity.revision}));
  await guest.data('/activities/'+fixture.id,404);
  console.log('PASS: removed the UI verification activity.');
  return;
 }
 const original = (await guest.data('/api/maker/activities')).items.map(item=>item.id);
 const users = [], people = [];
 let activity;
 try {
  for (let i=0;i<2;i++) {
   const username = 'signup_qa_' + now + i, password = 'Local-Signup-QA-'+now+i;
   const {response} = await admin.data('/api/v3/users',200,json('POST',{username,password}));
   users.push(response.uid);
   const client = new Client(); await client.login(username,password); people.push(client);
  }
  for(const patch of [{signupCapacity:0},{signupCapacity:'1.5'},{signupDeadline:beijing(11)}]){
   await admin.data(endpoint,400,json('POST',{...payload,...patch,action:'publish'}));
  }
  activity = await admin.data(endpoint,201,json('POST',{...payload,action:'publish'}));
  const loginEntry=await guest.call('/activities/'+activity.id+'?signin=1');assert.equal(loginEntry.status,302);assert.equal(loginEntry.headers.get('location'),'/login');
  const path = `/api/maker/activities/${activity.id}/registration`;
  const roster = `${endpoint}/${activity.id}/registrations`;
  const update = async (action, extra, status=200) => {
   const result = await admin.data(`${endpoint}/${activity.id}`,status,json('PUT',{...payload,...extra,action,revision:activity.revision}));
   if(status===200) activity=result;
   return result;
  };
  const signup = json('PUT',{registered:true}), cancel = json('PUT',{registered:false});
  const guestWrite = await guest.call(path, signup); assert([302,401,403].includes(guestWrite.status));
  const noCsrf = json('PUT',{registered:true}); noCsrf.headers['x-csrf-token']='invalid';
  await people[0].data(path,403,noCsrf);
  await guest.data(roster,403); await people[0].data(roster,403);
  const result = await Promise.all(people.map(client=>client.call(path,signup)));
  assert.deepEqual(result.map(response=>response.status).sort(),[200,409]);
  const winnerIndex = result.findIndex(response=>response.status===200);
  const winner = people[winnerIndex], other = people[1-winnerIndex];
  assert.equal((await winner.data(path,200,signup)).count,1);
  const publicState = await guest.data(path);
  assert.equal(publicState.registered,false);assert.equal(publicState.remaining,0);assert.equal(publicState.status,'full');
  assert.equal((await other.data(path+'?uid='+users[winnerIndex])).registered,false);
  let list = await admin.data(roster);
  assert.equal(list.total,1); assert.equal(list.items[0].uid,users[winnerIndex]);
  assert.deepEqual(Object.keys(list.items[0]).sort(),['registeredAt','uid','username','userslug']);
  assert.equal((await winner.data(path,200,cancel)).remaining,1);
  assert.equal((await winner.data(path,200,cancel)).count,0);
  await other.data(path,200,signup);
  await update('save',{signupCapacity:2});
  await winner.data(path,200,signup);
  await update('save',{signupCapacity:1},400);
  assert.equal((await admin.data(endpoint)).items.find(row=>row.id===activity.id).signupCount,2);
  await update('save',{signupCapacity:2,signupDeadline:beijing(-1)});
  const cancelled = await other.data(path,200,cancel);
  assert.equal(cancelled.status,'closed'); assert.equal(cancelled.count,1);
  await other.data(path,409,signup);
  await update('save',{signupEnabled:false,signupCapacity:2});
  assert.equal((await guest.data(path)).status,'disabled');
  await winner.data(path,200,cancel);
  await update('unpublish');
  await guest.data(path,404);
  assert.equal((await admin.data(roster)).total,0);
  await update('delete'); activity=undefined;
  assert.deepEqual((await guest.data('/api/maker/activities')).items.map(item=>item.id),original);
  console.log('PASS: signup permission, concurrent last seat, repeated signup and cancellation, cutoff, capacity edits, private roster, compatibility and cleanup.');
  const old = await guest.call('/read/5');
  assert.equal(old.status,302); assert.equal(old.headers.get('location'),'/topic/5');
  const topic = await fetch(origin+'/read/5');assert.equal(topic.status,200); assert.match(topic.url,/\/topic\/5(?:\/|$)/);
  const html=await topic.text(); assert.match(html,/创作记录清单/); assert.match(html,/component="post\/content"/);
  console.log('PASS: old reading links resolve to the original topic and its main post.');
 } finally {
  if(activity?.id){
   if(activity.status==='published') activity=await admin.data(`${endpoint}/${activity.id}`,200,json('PUT',{action:'unpublish',revision:activity.revision}));
   await admin.data(`${endpoint}/${activity.id}`,200,json('PUT',{action:'delete',revision:activity.revision}));
  }
  for(const uid of users)await admin.data('/api/v3/users/'+uid,200,{method:'DELETE'});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
