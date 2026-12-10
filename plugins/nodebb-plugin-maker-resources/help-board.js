'use strict';

const { randomUUID } = require('node:crypto');
const db = nodebb.require('./src/database');
const users = nodebb.require('./src/user');
const { generateToken } = nodebb.require('./src/middleware/csrf');
const { limiter } = require('./security');
const view = require('./help-board-view');
const board = '/help-board';
const manage = '/manage/help-board';
const key = 'maker:help-board:items';
const validId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const types = ['企业招募', '任务需求', '项目合作', '比赛组队', '其他'];
const fail = (message, status) => Object.assign(new Error(message), { status });
let pending = Promise.resolve();

function write(operation) {
 const result = pending.then(operation);
 pending = result.catch(() => {});
 return result;
}

function fields(body) {
 const data = {};
 for (const [name, label, max] of [['title','标题',120], ['body','说明',20000], ['reward','报酬',160], ['contact','联系方式',300]]) {
  const value = body[name] ?? '';
  if (typeof value !== 'string' || value.length > max) throw fail(label + '最多可填写 ' + max + ' 个字符',400);
  data[name] = value.trim();
 }
 if (!data.title || !data.body || !types.includes(body.type)) throw fail('请填写标题、说明并选择分类',400);
 return { ...data, type: body.type };
}

async function read(id) {
 const value = validId.test(id) && await db.getObjectField(key,id);
 if (!value) throw fail('需求不存在或已下架',404);
 return JSON.parse(value);
}

exports.init = function ({ router, guard, auth, requireAdmin, render, page }) {
 const cache = nodebb.require('./src/cache/lru')({ name: 'maker-help-board-list', max: 1, ttl: 60000 });
 const list = require('./help-board-list').create(db, cache, key);
 async function save(item) {
  await db.setObjectField(key, item.id, JSON.stringify(item));
  list.invalidate();
 }
 const signed = [...guard, nodebb.require('./src/middleware').ensureLoggedIn];
 function show(req,res,title,content) {
  res.set('Cache-Control','private, no-store');
  return page(req,res,{view:'page',document:{title},boardHtml:content});
 }
 const route = handler => async (req,res,next) => {
  try { await handler(req,res); } catch (error) {
   if (!error.status || res.headersSent) return next(error);
   res.status(error.status);
   return show(req,res,'互助区',view.notice(error.message));
  }
 };
 async function rights(req,item) {
  const admin = req.uid > 0 && await users.isAdministrator(req.uid);
  const editable = admin || req.uid === item.uid;
  if (item.hidden && !editable) throw fail('需求不存在或已下架',404);
  return { admin, editable };
 }
 async function canWrite(uid) {
  const account = await users.getUserFields(uid,['muted','mutedUntil']);
  if (await users.bans.isBanned(uid) || (Number(account.muted) && (!Number(account.mutedUntil) || Number(account.mutedUntil)>Date.now()))) throw fail('该账号当前无法发布或修改需求',403);
 }
 async function listing(req,res,admin) {
  const mine = req.query.mine === '1' && req.uid > 0;
  const category = types.includes(req.query.type) ? req.query.type : '';
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0,120) : '';
  const { rows, current, pages } = await list.page({ uid: req.uid, admin, mine, category, query, requestedPage: req.query.page });
  const uids = [...new Set(rows.map(item => item.uid))];
  const accounts = uids.length ? await users.getUsersFields(uids, ['username','userslug']) : [];
  const authors = new Map(uids.map((uid, i) => [uid, accounts[i]]));
  return show(req,res,admin?'互助区管理':'互助区',view.list({rows,authors,admin,mine,category,query,types,current,pages,uid:req.uid,csrf:admin && generateToken(req)}));
 }
 router.get(board,...guard,route((req,res)=>listing(req,res,false)));
 router.get(manage,...signed,requireAdmin,route((req,res)=>listing(req,res,true)));
 router.get(board+'/new',...signed,route((req,res)=>show(req,res,'发布需求',view.form({id:randomUUID(),type:'任务需求'},types,generateToken(req)))));
 router.get(board+'/:id/edit',...signed,route(async(req,res)=>{
  const item = await read(req.params.id);
  if (!(await rights(req,item)).editable) throw fail('只有发布者和管理员可以编辑',403);
  await show(req,res,'编辑需求',view.form(item,types,generateToken(req)));
 }));
 router.get(board+'/:id',...guard,route(async(req,res)=>{
  const item = await read(req.params.id);
  const permission = await rights(req,item);
  const [author, html] = await Promise.all([users.getUserFields(item.uid,['username','userslug']),render(item.body)]);
  await show(req,res,item.title,view.detail(item,author,html,permission,permission.editable && generateToken(req)));
 }));
 router.post(board,...auth,limiter({limit:12,windowMs:60000}),route(async(req,res)=>{
  await canWrite(req.uid);
  const id=req.body.id;
  if (typeof id!=='string'||!validId.test(id)) throw fail('发布表单已失效，请重新打开',400);
  const data=fields(req.body);
  await write(async()=>{
   const existing=await db.getObjectField(key,id);
   if (existing) {
    if (JSON.parse(existing).uid!==req.uid) throw fail('需求编号已使用，请重新打开表单',409);
    return;
   }
   await save({...data,id,uid:req.uid,created:Date.now(),revision:1,closed:false,hidden:false,pinned:false});
  });
  res.redirect(303,board+'/'+id);
 }));
 router.post(board+'/:id',...auth,route(async(req,res)=>{
  const action=req.body.action;
  const returnTo=await write(async()=>{
   const item=await read(req.params.id);
   const {admin,editable}=await rights(req,item);
   if (!editable) throw fail('无权管理该需求',403);
   if (Number(req.body.revision)!==item.revision) throw fail('需求已更新，请返回并刷新后重试',409);
   if (!admin) await canWrite(req.uid);
   if (action==='edit') Object.assign(item,fields(req.body));
   else if (action==='open'||action==='close') item.closed=action==='close';
   else {
    if (!admin) throw fail('仅管理员可执行此操作',403);
    if (action==='delete') {
     if (req.body.confirm!=='delete') throw fail('请确认删除',400);
     await db.deleteObjectField(key,item.id);
     list.invalidate();
     return manage;
    }
    if (action==='pin'||action==='unpin') item.pinned=action==='pin';
    else if (action==='hide'||action==='restore') item.hidden=action==='hide';
    else throw fail('无效操作',400);
   }
   item.revision++;
   await save(item);
   return req.body.from==='manage'&&admin ? manage : board+'/'+item.id;
  });
  res.redirect(303,returnTo);
 }));
};
