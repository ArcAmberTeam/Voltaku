const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const core = createRequire(path.resolve(__dirname, '../../forum/package.json'));
core('./require-main');
core('./nodebb-global');
core('nconf').argv().env({separator:'__'});
core('./src/prestart').loadConfig(path.resolve(__dirname, '../../forum/config.json'));
core('./src/prestart').setupWinston();
const db = core('./src/database');
const origin = 'http://localhost:4567';
const cms = '/api/maker/manage/cms';
const slug = 'qa-cms-' + Date.now(), publicPath = '/pages/' + slug;
let cookie = '', csrf = '';
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
async function http(url, options = {}, expected = 200, authenticated = false) {
 const headers = { ...(authenticated ? {cookie, 'x-csrf-token': csrf} : {}), ...options.headers };
 const response = await fetch(origin + url, { redirect:'manual', ...options, headers });
 if (authenticated && response.headers.getSetCookie().length) cookie = response.headers.getSetCookie().map(c => c.split(';',1)[0]).join('; ');
 const body = (response.headers.get('content-type') || '').includes('json') ? await response.json() : await response.text();
 assert.equal(response.status, expected, `${url} unexpected status ${response.status}: ${typeof body === 'object' ? JSON.stringify(body) : body.slice(0,160)}`);
 return body;
}
const authed = (url, options, expected) => http(url,options,expected,true);
const pageWrite=(revision,action,title='',content='',status=200)=>authed(cms+'/pages/'+slug,json('PUT',{revision,action,title,content}),status);
function state(html) { return JSON.parse(html.match(/<script id="editorial-state" type="application\/json">([^]*?)<\/script>/)[1]); }
async function test() {
 await db.init();
 const settings = await Promise.all(['navigation','homepage'].map(async name=>{
  const key='maker:cms:'+name;
  return {name,key,original:await db.getObject(key),testRevision:0};
 }));
 let revision;
 try {
  csrf=(await authed('/api/config')).csrf_token;
  const {adminPassword} = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../runtime/local-secrets.json'),'utf8'));
  await authed('/login',json('POST',{username:'admin',password:adminPassword}));
  csrf=(await authed('/api/config')).csrf_token;
  for(const section of ['pages','navigation','homepage'])await http(cms+'/'+section,{},403);
  await authed(cms+'/pages/'+slug,{...json('PUT',{revision:0,action:'draft',title:'测试'}),headers:{'Content-Type':'application/json','x-csrf-token':'invalid'}},403);
  const draft = await pageWrite(0,'draft','CMS 验证草稿','## 私有正文',201); revision=draft.revision;
  await http(publicPath,{},404);
  await http(publicPath+'?preview=1',{},404);
  assert.match(await authed(publicPath+'?preview=1'),/<h2[^>]*>私有正文<\/h2>/);
  const [navRecord,homeRecord]=settings;
  const nav=await authed(cms+'/navigation');
  const added={label:'CMS 验证菜单',href:publicPath,enabled:true,newTab:true};
  await authed(cms+'/navigation',json('PUT',{revision:nav.revision,items:[{...added,href:'file:///sample.txt'}]}),400);
  const newNav=await authed(cms+'/navigation',json('PUT',{revision:nav.revision,items:[added,...nav.items]}));navRecord.testRevision=newNav.revision;
  assert(!(await http('/')).includes('CMS 验证菜单'));
  let page=await pageWrite(revision,'publish','CMS 验证页面','## 公开正文\n\n[论坛首页](/feed)\n\n<iframe src="https://example.com"></iframe>');revision=page.revision;
  const render=await http(publicPath);assert.match(render,/<h2[^>]*>公开正文<\/h2>/);assert(!render.includes('<iframe'));
  for(const url of ['/','/feed','/resources','/read/1',publicPath])assert((await http(url)).includes('CMS 验证菜单'),url);
  assert.match(render,/<a href="\/pages\/qa-cms-[0-9]+" class="active" aria-current="page" target="_blank" rel="noopener noreferrer">CMS 验证菜单/);
  await authed(cms+'/navigation',json('PUT',nav),409);
  page=await pageWrite(revision,'draft','更新中的草稿','尚未发布的正文');revision=page.revision;
  assert(!(await http(publicPath)).includes('尚未发布的正文'));
  assert((await authed(publicPath+'?preview=1')).includes('尚未发布的正文'));
  assert((await authed(cms+'/pages')).items.some(item=>item.slug===slug&&item.publishedTitle==='CMS 验证页面'));
  await pageWrite(revision,'delete','','',409);
  const home=await authed(cms+'/homepage');
  const builtin=Object.fromEntries(home.items.map(item=>[item.type,item]));
  const content={id:crypto.randomUUID(),type:'content',enabled:true,title:'CMS 验证模块',content:'## 自定义内容正文',label:'查看页面',href:publicPath};
  const items=[content,{...builtin.intro,title:'CMS 首页简介',content:'首页验证说明'},{...builtin.boards,enabled:false},builtin.discussions,builtin.banners];
  const newHome=await authed(cms+'/homepage',json('PUT',{revision:home.revision,items}));homeRecord.testRevision=newHome.revision;
  const root=state(await http('/'));
  assert.deepEqual(root.homepage.map(block=>block.type),['content','intro','discussions','banners']);
  assert.match(root.homepage[0].html,/<h2[^>]*>自定义内容正文<\/h2>/);
  assert.equal(root.homepage[1].title,'CMS 首页简介');
  assert.equal(state(await http('/feed?cid=1')).homepage,null);
  page=await pageWrite(revision,'unpublish');revision=page.revision;
  await http(publicPath,{},404);
  assert(!(await http('/resources')).includes('CMS 验证菜单'));
  await pageWrite(revision,'delete');revision=undefined;
  await authed(cms+'/pages/'+slug,{},404);
  console.log('PASS: administrator permission and CSRF, private draft and published snapshot, sanitization, menu order and hidden draft links, homepage layout and filtered feed, unpublish and delete.');
 } finally {
  if(revision!==undefined)await db.deleteObjectField('maker:cms:pages',slug);
  for(const snapshot of settings){
   if(!snapshot.testRevision)continue;
   db.objectCache.del(snapshot.key);
   const current=await db.getObject(snapshot.key);
   assert.equal(Number(current?.revision),snapshot.testRevision,'CMS settings changed during verification; avoid overwriting');
   if(snapshot.original)await db.setObject(snapshot.key,snapshot.original);
   else await db.delete(snapshot.key);
  }
  await db.close();
 }
}
test().then(()=>process.exit(0)).catch(error=>{console.error(error);process.exit(1);});
