'use strict';

const { randomUUID } = require('node:crypto');
const db = nodebb.require('./src/database');
const user = nodebb.require('./src/user');
const { safeLink } = require('./cms');
const key = 'maker:activities';
const validId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const utcOffset = 8 * 60 * 60 * 1000;
const modes = ['online', 'onsite', 'hybrid'];

function fail(message, status = 400) {
 throw Object.assign(new Error(message), { status });
}

function field(value, max, label) {
 if (typeof value !== 'string' || value.trim().length > max) fail(`${label}最多 ${max} 个字符`);
 return value.trim();
}

function eventTime(value) {
 if (value === '') return null;
 if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) fail('请填写有效的北京时间');
 const time = Date.parse(value + '+08:00');
 if (!Number.isFinite(time) || new Date(time + utcOffset).toISOString().slice(0, 16) !== value) fail('请填写有效的北京时间');
 return time;
}

function details(body) {
 const title = field(body.title, 100, '活动名称');
 const summary = field(body.summary, 240, '活动简介');
 const content = field(body.content, 12000, '活动正文');
 const location = field(body.location, 120, '活动地点或平台');
 const registration = field(body.registration, 500, '报名链接');
 if (!title || !modes.includes(body.mode)) fail('请填写活动名称并选择活动形式');
 const startsAt = eventTime(body.start), endsAt = eventTime(body.end);
 if (startsAt !== null && endsAt !== null && endsAt <= startsAt) fail('结束时间必须晚于开始时间');
 return { title, summary, content, location, registration: registration ? safeLink(registration) : '', mode: body.mode, startsAt, endsAt };
}

const registrationKey = id => `maker:activity:${id}:registrations`;

async function registrationSettings(body, record, data) {
 const enabled = body.signupEnabled ?? record?.signupEnabled ?? false;
 if (typeof enabled !== 'boolean') fail('站内报名设置无效');
 const submittedCapacity = body.signupCapacity === undefined ? record?.signupCapacity : body.signupCapacity;
 const capacity = submittedCapacity == null || submittedCapacity === '' ? null :
  /^(?:[1-9]\d{0,4}|100000)$/.test(String(submittedCapacity)) && ['number', 'string'].includes(typeof submittedCapacity) ? Number(submittedCapacity) : NaN;
 if (Number.isNaN(capacity)) fail('人数上限须为 1 至 100000 的整数，留空表示不限');
 const deadline = body.signupDeadline === undefined ? record?.signupDeadline ?? null : eventTime(body.signupDeadline);
 if (deadline !== null && data.startsAt !== null && deadline > data.startsAt) fail('报名截止时间不能晚于活动开始时间');
 if (capacity !== null && record && capacity < await db.sortedSetCard(registrationKey(record.id))) fail('人数上限不能小于当前已报名人数');
 return { signupEnabled: enabled, signupCapacity: capacity, signupDeadline: deadline };
}

async function registrationState(activity, uid) {
 const key = registrationKey(activity.id);
 const [count, score] = await Promise.all([db.sortedSetCard(key), uid > 0 ? db.sortedSetScore(key, uid) : null]);
 const enabled = activity.signupEnabled === true;
 const capacity = activity.signupCapacity ?? null;
 const deadline = activity.signupDeadline ?? activity.startsAt;
 const registered = score != null;
 const now = Date.now();
 const remaining = capacity === null ? null : Math.max(0, capacity - count);
 let status = 'open';
 if (!enabled) status = 'disabled';
 else if (now >= activity.endsAt) status = 'ended';
 else if (now >= deadline) status = 'closed';
 else if (remaining === 0) status = 'full';
 return { enabled, capacity, remaining, deadline, count, status, registered, canCancel: registered && now < activity.endsAt };
}

async function load(id) {
 if (!validId.test(id)) return null;
 const stored = await db.getObjectField(key, id);
 return stored ? JSON.parse(stored) : null;
}

async function all() {
 const stored = await db.getObject(key);
 return Object.values(stored || {}).map(value => JSON.parse(value));
}

function phase(activity, now) {
 if (now >= activity.endsAt) return 'ended';
 if (now >= activity.startsAt) return 'ongoing';
 return 'upcoming';
}

function publicFields(activity, now) {
 const { id, title, summary, mode, location, startsAt, endsAt, pinned } = activity;
 return { id, title, summary, mode, location, startsAt, endsAt, pinned, phase: phase(activity, now) };
}

function listing(activities, now) {
 const rank = { ongoing: 0, upcoming: 1, ended: 2 };
 return activities.filter(activity => activity.status === 'published').map(activity => publicFields(activity, now))
  .sort((a, b) => Number(b.pinned) - Number(a.pinned) || rank[a.phase] - rank[b.phase] ||
   (a.phase === 'ended' ? b.endsAt - a.endsAt : a.startsAt - b.startsAt) || a.id.localeCompare(b.id));
}

let pendingWrite = Promise.resolve();
function serialize(operation) {
 const result = pendingWrite.then(operation);
 pendingWrite = result.catch(() => {});
 return result;
}

function init({ router, guard, auth, requireAdmin, wrap, render, page }) {
 const adminPath = '/api/maker/manage/activities';
 const adminRead = [...guard, requireAdmin];
 const adminWrite = [...auth, requireAdmin];

 async function publicDetail(id, uid) {
  const activity = await load(id);
  if (activity?.status !== 'published') return null;
  const [html, signup] = await Promise.all([render(activity.content), registrationState(activity, uid)]);
  return { ...publicFields(activity, Date.now()), registration: activity.registration, html, signup };
 }

 router.get('/activities', ...guard, wrap((req, res) => page(req, res, { view: 'activities' })));
 router.get('/activities/:id', ...guard, wrap(async (req, res) => {
  const activity = await publicDetail(req.params.id, req.uid);
  if (activity && !req.uid && req.query.signin === '1') {
   req.session.returnTo = `/activities/${activity.id}`;
   return res.redirect('/login');
  }
  if (!activity) res.status(404);
  await page(req, res, { view: 'activity', activity });
 }));
 router.get('/api/maker/activities', ...guard, wrap(async (req, res) => res.json({ items: listing(await all(), Date.now()) })));
 const signupPath = '/api/maker/activities/:id/registration';
 async function publishedActivity(id) {
  const activity = await load(id);
  if (activity?.status !== 'published') fail('活动不存在或已下线', 404);
  return activity;
 }
 router.get(signupPath, ...guard, wrap(async (req, res) => res.json(await registrationState(await publishedActivity(req.params.id), req.uid))));
 router.put(signupPath, ...auth, wrap((req, res) => serialize(async () => {
  const activity = await publishedActivity(req.params.id);
  const { registered } = req.body;
  if (typeof registered !== 'boolean') fail('报名操作无效');
  const current = await registrationState(activity, req.uid);
  if (registered === current.registered) return res.json(current);
  const key = registrationKey(activity.id);
  if (registered) {
   if (current.status !== 'open') fail({ disabled: '此活动未启用站内报名', ended: '活动已结束', closed: '报名已截止', full: '报名名额已满' }[current.status], 409);
   await db.sortedSetAdd(key, Date.now(), req.uid);
  } else {
   if (!current.canCancel) fail('活动已结束，报名记录将保留', 409);
   await db.sortedSetRemove(key, req.uid);
  }
  res.json(await registrationState(activity, req.uid));
 })));
 router.get(adminPath, ...adminRead, wrap(async (req, res) => {
  const activities = (await all()).sort((a, b) => b.updated - a.updated);
  const counts = await db.sortedSetsCard(activities.map(activity => registrationKey(activity.id)));
  const items = activities.map(({ content, registration, author, ...item }, index) => ({ ...item, signupCount: counts[index] }));
  res.json({ items });
 }));
 router.get(adminPath + '/:id/registrations', ...adminRead, wrap(async (req, res) => {
  const activity = await load(req.params.id);
  if (!activity) fail('活动不存在', 404);
  const key = registrationKey(activity.id);
  const total = await db.sortedSetCard(key);
  const pageSize = 30;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const requestedPage = Number(req.query.page || 1);
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) fail('页码无效');
  const page = Math.min(requestedPage, pages);
  const start = (page - 1) * pageSize;
  const rows = await db.getSortedSetRangeWithScores(key, start, start + pageSize - 1);
  const accounts = await user.getUsersFields(rows.map(row => row.value), ['username', 'userslug']);
  const items = rows.map(({ value, score }, index) => ({ uid: Number(value), username: accounts[index]?.username || '已注销用户', userslug: accounts[index]?.userslug || '', registeredAt: score }));
  res.json({ title: activity.title, capacity: activity.signupCapacity ?? null, total, page, pages, items });
 }));
 router.get(adminPath + '/:id', ...adminRead, wrap(async (req, res) => {
  const record = await load(req.params.id);
  if (!record) fail('活动不存在', 404);
  res.json(record);
 }));

 async function save(req, res, record) {
  const body = req.body;
  if (!['save', 'publish'].includes(body.action)) fail('活动操作无效');
  const data = details(body);
  const status = body.action === 'publish' ? 'published' : record?.status || 'draft';
  if (status === 'published' && (data.startsAt === null || data.endsAt === null || !data.summary)) fail('发布前请填写活动简介、开始时间和结束时间');
  const signupSettings = await registrationSettings(body, record, data);
  const now = Date.now();
  const activity = {
   ...data,
   ...signupSettings,
   id: record?.id || randomUUID(),
   status,
   pinned: record?.pinned || false,
   author: record?.author || req.uid,
   created: record?.created || now,
   updated: now,
   revision: (record?.revision || 0) + 1,
  };
  await db.setObjectField(key, activity.id, JSON.stringify(activity));
  res.status(record ? 200 : 201).json(activity);
 }

 router.post(adminPath, ...adminWrite, wrap((req, res) => serialize(async () => {
  if ((await all()).length >= 200) fail('最多保留 200 个活动，请清理不再使用的草稿');
  await save(req, res, null);
 })));

 router.put(adminPath + '/:id', ...adminWrite, wrap((req, res) => serialize(async () => {
  const activity = await load(req.params.id);
  if (!activity) fail('活动不存在', 404);
  const { revision, action } = req.body;
  if (revision !== activity.revision) fail('活动已在其他窗口修改，请刷新后重试', 409);
  if (action === 'save' || action === 'publish') return save(req, res, activity);
  if (action === 'delete') {
   if (activity.status === 'published') fail('请先下线活动再删除', 409);
   await db.deleteObjectField(key, activity.id);
   await db.delete(registrationKey(activity.id));
   return res.json({ ok: true });
  }
  if (!['unpublish', 'pin', 'unpin'].includes(action)) fail('活动操作无效');
  if (activity.status !== 'published') fail('该操作只适用于已发布的活动', 409);
  const next = {
   ...activity,
   status: action === 'unpublish' ? 'offline' : 'published',
   pinned: action === 'pin',
   updated: Date.now(),
   revision: activity.revision + 1,
  };
  await db.setObjectField(key, activity.id, JSON.stringify(next));
  res.json(next);
 })));
}

module.exports = { init };
