'use strict';
const core = p => nodebb.require(p);
const db = core('./src/database'), user = core('./src/user'), api = core('./src/api'), events = core('./src/events');
const fail = (message, status = 400) => Object.assign(new Error(message), {status});
module.exports.init = ({router, guard, auth, requireAdmin, wrap}) => {
 router.get('/api/maker/manage/users', ...guard, requireAdmin, wrap(async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
  const status = String(req.query.status || 'all');
  if (!['all', 'banned', 'active'].includes(status)) throw fail('成员状态无效');
  let ids;
  if (q) {
   // Local username lookup only: never resolve user-supplied URLs or remote actors.
   const last = q.slice(0,-1) + String.fromCharCode(q.charCodeAt(q.length-1)+1);
   ids = (await db.getSortedSetRangeByLex('username:sorted', q, last, 0, 500)).map(v => v.split(':').pop());
   if (/^\d+$/.test(q) && await user.exists(Number(q))) ids.unshift(q);
   ids = [...new Set(ids.map(String))];
  } else ids = await db.getSortedSetRevRange('users:joindate', 0, -1);
  ids = ids.filter(id => /^\d+$/.test(String(id)) && Number(id)>0);
  const banned = new Set((await db.getSortedSetRange('users:banned',0,-1)).map(String));
  if (status !== 'all') ids = ids.filter(id => banned.has(String(id)) === (status === 'banned'));
  const total = ids.length, pages = Math.max(1, Math.ceil(total/20));
  const page = Math.min(pages, Math.max(1, parseInt(req.query.page,10)||1));
  const rows = await user.getUsersFields(ids.slice((page-1)*20,page*20), ['uid','username','userslug','joindate','lastonline','postcount','reputation','banned','banned:expire','email:confirmed']);
  const items = await Promise.all(rows.map(async row => ({...row,isAdmin:await user.isAdministrator(row.uid)})));
  res.json({items,total,page,pages});
 }));
 let pending = Promise.resolve();
 router.post('/api/maker/manage/users/:uid/:action', ...auth, requireAdmin, wrap(async (req,res) => {
  const task = pending.then(async () => {
   const uid = Number(req.params.uid), action = req.params.action;
   if (!Number.isSafeInteger(uid) || uid<=0 || !await user.exists(uid)) throw fail('成员不存在',404);
   if (!['ban','unban','revoke'].includes(action)) throw fail('操作无效');
   if (uid === req.uid || await user.isAdministrator(uid)) throw fail('此处不能操作自己或管理员账号',403);
   const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
   if (reason.length<2 || reason.length>300 || /[<>]/.test(reason)) throw fail('请填写 2–300 字的操作原因，不能包含 HTML 标签');
   if (action === 'ban') {
    const days = Number(req.body.days);
    if (![1,7,30,0].includes(days)) throw fail('请选择有效封禁期限');
    if (Number(await user.getUserField(uid,'banned'))) throw fail('该成员已被封禁，请刷新列表',409);
    await api.users.ban(req,{uid,reason,until:days ? Date.now()+days*86400000 : 0});
    await user.auth.revokeAllSessions(uid);
   } else if (action === 'unban') {
    if (!Number(await user.getUserField(uid,'banned'))) throw fail('该成员未被封禁，请刷新列表',409);
    await api.users.unban(req,{uid,reason});
   } else {
    await user.auth.revokeAllSessions(uid);
   }
   await events.log({type:'settings-change',uid:req.uid,ip:req.ip,action:'member-'+action,targetUid:uid,reason});
   res.json({ok:true});
  });
  pending = task.catch(()=>{}); await task;
 }));
};
