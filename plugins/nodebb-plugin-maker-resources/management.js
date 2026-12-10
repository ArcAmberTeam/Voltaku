'use strict';

const core = p => nodebb.require(p);
const db = core('./src/database');
const categories = core('./src/categories');
const topics = core('./src/topics');
const api = core('./src/api');
const events = core('./src/events');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const fields = ['cid', 'parentCid', 'name', 'description', 'isSection', 'disabled', 'order', 'icon', 'bgColor', 'color', 'topic_count', 'post_count'];

async function list() {
 const ids = (await categories.getAllCidsFromSet('categories:cid')).filter(id => Number(id) > 0);
 return (await categories.getCategoriesFields(ids, fields)).filter(c => c?.cid);
}
function tree(rows) {
 const result = [], visited = new Set();
 function visit(parent, depth) {
  for (const row of rows.filter(c => Number(c.parentCid) === parent).sort((a,b) => a.order-b.order || a.cid-b.cid)) {
   if (visited.has(row.cid)) continue;
   visited.add(row.cid); result.push({...row, depth}); visit(Number(row.cid), depth+1);
  }
 }
 visit(0, 0);
 for (const row of rows) if (!visited.has(row.cid)) result.push({...row, depth:0});
 return result;
}
async function existing(cid) {
 if (!/^\d+$/.test(String(cid)) || Number(cid) <= 0 || !await categories.exists(cid)) throw fail('板块不存在',404);
 return categories.getCategoryFields(cid, fields);
}
async function containsTopics(cid) {
 const ids = await db.getSortedSetRange('topics:tid', 0, -1);
 return (await topics.getTopicsFields(ids, ['tid','cid'])).some(t => t.tid && String(t.cid) === String(cid));
}
async function validate(body, cid) {
 const name = typeof body.name === 'string' ? body.name.trim() : '';
 const description = typeof body.description === 'string' ? body.description.trim() : '';
 const parentCid = Number(body.parentCid), order = Number(body.order);
 if (!name || name.length > 80 || /[<>]/.test(name)) throw fail('名称须为 1–80 个字符，不能包含 HTML 标签');
 if (description.length > 1000) throw fail('板块介绍最多 1000 个字符');
 if (!Number.isInteger(parentCid) || parentCid < 0 || !Number.isInteger(order) || order < 1 || order > 10000) throw fail('父级或排序位置无效');
 if (typeof body.isSection !== 'boolean' || typeof body.disabled !== 'boolean') throw fail('板块类型或状态无效');
 if (!/^#[a-f\d]{6}$/i.test(body.bgColor) || !/^#[a-f\d]{6}$/i.test(body.color)) throw fail('请选择有效颜色');
 if (typeof body.icon !== 'string' || !/^(|fa-[a-z0-9-]+)$/.test(body.icon)) throw fail('图标格式无效');
 const seen = new Set(cid ? [Number(cid)] : []);
 let ancestor = parentCid;
 while (ancestor) {
  if (seen.has(ancestor)) throw fail('不能将自身或子板块设为父级');
  seen.add(ancestor); ancestor = Number((await existing(ancestor)).parentCid);
 }
 if (cid && body.isSection && await containsTopics(cid)) throw fail('该板块仍有帖子，请先移动帖子再改为分区');
 const resourceCid = await db.getObjectField('maker:settings','resourceCid');
 if (cid && String(cid) === String(resourceCid) && (body.isSection || body.disabled)) throw fail('这是资源发布板块，请先更换资源发布位置再操作');
 return {name, description, parentCid, order, isSection:body.isSection?1:0, disabled:body.disabled?1:0, bgColor:body.bgColor, color:body.color, icon:body.icon};
}

module.exports.init = ({router, guard, auth, requireAdmin, wrap}) => {
 // Serialize local structural changes so two editors cannot create a parent cycle.
 let pending = Promise.resolve();
 const mutation = fn => wrap((req,res) => { const task = pending.then(() => fn(req,res)); pending = task.catch(()=>{}); return task; });
 router.get('/api/maker/manage/categories', ...guard, requireAdmin, wrap(async(req,res) => {
  const rows = await list();
  const ids = await db.getSortedSetRange('topics:tid',0,-1);
  const content = await topics.getTopicsFields(ids,['tid','cid','deleted','scheduled','postcount']);
  for (const row of rows) {
   const active = content.filter(t=>t.tid&&t.cid===row.cid&&!t.deleted&&!t.scheduled);
   row.topic_count=active.length;row.post_count=active.reduce((sum,t)=>sum+t.postcount,0);
   row.deletedTopics=content.filter(t=>t.tid&&t.cid===row.cid&&t.deleted).length;
  }
  res.json({items:tree(rows), resourceCid:Number(await db.getObjectField('maker:settings','resourceCid'))});
 }));
 router.post('/api/maker/manage/categories', ...auth, requireAdmin, mutation(async(req,res) => {
  const values = await validate(req.body);
  const category = await api.categories.create(req, {...values, disabled:1, uid:req.uid});
  await api.categories.update(req, {cid:category.cid, values});
  await events.log({type:'settings-change',uid:req.uid,ip:req.ip,action:'create-category',cid:category.cid});
  res.status(201).json({cid:category.cid});
 }));
 router.put('/api/maker/manage/categories/:cid', ...auth, requireAdmin, mutation(async(req,res) => {
  await existing(req.params.cid);
  const values = await validate(req.body,req.params.cid);
  await api.categories.update(req, {cid:req.params.cid,values});
  await events.log({type:'settings-change',uid:req.uid,ip:req.ip,action:'update-category',cid:req.params.cid});
  res.json({ok:true});
 }));
 router.post('/api/maker/manage/categories/:cid/reorder', ...auth, requireAdmin, mutation(async(req,res) => {
  const row = await existing(req.params.cid);
  if (!['up','down'].includes(req.body.direction)) throw fail('排序方向无效');
  const siblings = (await list()).filter(c=>c.parentCid===row.parentCid).sort((a,b)=>a.order-b.order||a.cid-b.cid);
  const current = siblings.findIndex(c=>c.cid===row.cid), target = current+(req.body.direction==='up'?-1:1);
  if (target<0 || target>=siblings.length) throw fail('已经位于同级列表边缘');
  await api.categories.update(req,{cid:row.cid,values:{order:target+1}}); res.json({ok:true});
 }));
 router.delete('/api/maker/manage/categories/:cid', ...auth, requireAdmin, mutation(async(req,res) => {
  const row = await existing(req.params.cid);
  if (req.body.name !== row.name) throw fail('请输入准确的板块名称确认删除');
  if (!row.disabled) throw fail('请先停用这个板块，再执行删除');
  if (String(row.cid) === String(await db.getObjectField('maker:settings','resourceCid'))) throw fail('不能删除资源发布板块');
  if ((await list()).some(c=>c.parentCid===row.cid) || await containsTopics(row.cid)) throw fail('板块包含子板块或帖子（包括已删除帖子），请先移动或清理内容',409);
  await api.categories.delete(req,{cid:row.cid}); res.json({ok:true});
 }));
 router.put('/api/maker/manage/resource-category', ...auth, requireAdmin, mutation(async(req,res) => {
  const row = await existing(req.body.cid);
  if (row.disabled || row.isSection) throw fail('请选择启用中的可发帖板块');
  await db.setObjectField('maker:settings','resourceCid',row.cid);
  await events.log({type:'settings-change',uid:req.uid,ip:req.ip,action:'resource-category',cid:row.cid}); res.json({ok:true});
 }));
 router.post('/api/maker/manage/topics/:tid/move-category', ...auth, requireAdmin, mutation(async(req,res) => {
  const destination = await existing(req.body.cid);
  const topic = await topics.getTopicData(req.params.tid);
  if (!topic || topic.deleted) throw fail('请先恢复帖子再移动');
  if (destination.disabled || destination.isSection) throw fail('目标必须是启用中的可发帖板块');
  await api.topics.move(req,{tid:req.params.tid,cid:destination.cid}); res.json({ok:true});
 }));
};
module.exports.tree = tree;
