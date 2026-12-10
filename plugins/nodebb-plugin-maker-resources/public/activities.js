'use strict';

const activityApi = '/api/maker/manage/activities';
const activityModes = { online: '线上', onsite: '线下', hybrid: '线上 / 线下' };
const activityPhases = { upcoming: '即将开始', ongoing: '进行中', ended: '已结束' };
const activityStates = { draft: '草稿', offline: '已下线', published: '已发布' };
const eventDate = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'short', day: 'numeric' });
const eventDateTime = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const eventTimeInput = value => value == null ? '' : new Date(value + 8 * 60 * 60 * 1000).toISOString().slice(0, 16);

function eventBadge(phase) {
 return `<span class="activity-status ${esc(phase)}">${activityPhases[phase]}</span>`;
}

function eventRange(activity) {
 if (activity.startsAt == null || activity.endsAt == null) return '时间待定';
 return `${eventDateTime.format(activity.startsAt)} 至 ${eventDateTime.format(activity.endsAt)}（北京时间）`;
}

function mountSignup(activity) {
 const panel = document.querySelector('#activity-signup');
 if (!panel) return;
 const path = `/api/maker/activities/${activity.id}/registration`;
 function show(signup, message = '') {
  if (!signup.enabled && !signup.registered) {
   panel.textContent = message;
   return;
  }
  const label = { open: '报名开放', full: '名额已满', closed: '报名已截止', ended: '活动已结束', disabled: '报名已关闭' }[signup.status];
  const seats = signup.capacity === null ? `已报名 ${signup.count} 人` : `已报名 ${signup.count} / ${signup.capacity} 人 · 剩余 ${signup.remaining} 个名额`;
  const button = signup.registered
   ? signup.canCancel ? '<button class="button secondary compact" type="button" data-register="false">取消报名</button>' : ''
   : signup.status === 'open' ? state.uid
    ? '<button class="button compact" type="button" data-register="true">立即报名</button>'
    : `<a class="button compact" href="/activities/${activity.id}?signin=1">登录后报名</a>` : '';
  panel.innerHTML = `<div class="activity-signup-top"><div><h2>站内报名</h2><p>${seats}</p><p>截止 ${eventDateTime.format(signup.deadline)}（北京时间）</p></div><div class="activity-signup-action"><span>${signup.registered ? '已报名' : label}</span>${button}</div></div><p class="signup-feedback" role="status">${esc(message)}</p>`;
  const control = panel.querySelector('[data-register]');
  if (!control) return;
  control.onclick = async () => {
   const registered = control.dataset.register === 'true';
   control.disabled = true;
   try {
    const next = await request(path, json('PUT', { registered }));
    show(next, registered ? '报名成功' : '已取消报名');
   } catch (error) {
    try { show(await request(path), error.message); }
    catch { panel.querySelector('.signup-feedback').textContent = error.message; }
   } finally { control.disabled = false; }
  };
 }
 show(activity.signup);
}

function activityCard(activity) {
 return `<article class="activity-card">
  <div class="activity-card-top"><time datetime="${new Date(activity.startsAt).toISOString()}">${eventDate.format(activity.startsAt)}</time>${eventBadge(activity.phase)}</div>
  <h2><a href="/activities/${activity.id}">${esc(activity.title)}</a></h2>
  <p>${esc(activity.summary)}</p>
  <div class="activity-card-meta"><span>${activityModes[activity.mode]}</span>${activity.location ? `<span>${esc(activity.location)}</span>` : ''}${activity.pinned ? '<span>置顶</span>' : ''}</div>
  <a class="text-link" href="/activities/${activity.id}" aria-label="查看活动 ${esc(activity.title)}">查看活动</a>
 </article>`;
}

async function activitiesPage() {
 const [{ items }, cats] = await Promise.all([request('/api/maker/activities'), request('/api/maker/editor/categories')]);
 const filter = new URLSearchParams(location.search).get('status');
 const selected = Object.hasOwn(activityPhases, filter) ? filter : '';
 const shown = selected ? items.filter(activity => activity.phase === selected) : items;
 app.innerHTML = `<div class="community-layout activity-layout">${communitySidebar(cats, { activities: true })}
  <section class="activity-page" aria-labelledby="activity-title">
   <div class="activity-header"><div><h1 id="activity-title">社区活动</h1><p>查看社区赛事、工作坊与线上交流活动。</p></div>
    ${state.isAdmin ? '<div class="activity-actions"><button type="button" class="button compact" id="publish-activity">发布活动</button><a class="button secondary compact" href="/manage?section=activities">活动管理</a></div>' : ''}</div>
   <nav class="activity-filters" aria-label="按活动进度筛选">${[['', '全部活动'], ...Object.entries(activityPhases)].map(([phase, label]) => `<a href="/activities${phase ? '?status=' + phase : ''}"${selected === phase ? ' aria-current="page"' : ''}>${label} <span>${phase ? items.filter(item => item.phase === phase).length : items.length}</span></a>`).join('')}</nav>
   ${shown.length ? `<div class="activity-grid">${shown.map(activityCard).join('')}</div>` : `<div class="empty activity-empty"><h2>${selected ? '暂无' + activityPhases[selected] + '的活动' : '暂无社区活动'}</h2><p>${selected ? '可切换到其他进度查看。' : '活动发布后会在这里显示。'}</p>${selected ? '<a class="text-link" href="/activities">查看全部活动</a>' : ''}</div>`}
  </section></div>`;
 const publish = document.querySelector('#publish-activity');
 if (publish) publish.onclick = () => editActivity(null, async activity => {
  location.href = activity.status === 'published' ? '/activities/' + activity.id : '/manage?section=activities';
 });
}

async function activityPage() {
 const activity = state.activity;
 const cats = await request('/api/maker/editor/categories');
 app.innerHTML = `<div class="community-layout activity-layout">${communitySidebar(cats, { activities: true })}<section class="activity-page">
  <a class="text-link activity-back" href="/activities">返回社区活动</a>
  ${activity ? `<article class="activity-detail">
    <div class="activity-detail-heading"><div>${eventBadge(activity.phase)}<h1>${esc(activity.title)}</h1></div>${state.isAdmin ? '<button class="button secondary compact" id="edit-activity" type="button">编辑活动</button>' : ''}</div>
    <p class="activity-detail-summary">${esc(activity.summary)}</p>
    <dl class="activity-facts"><div><dt>活动时间</dt><dd>${eventRange(activity)}</dd></div><div><dt>活动形式</dt><dd>${activityModes[activity.mode]}</dd></div>${activity.location ? `<div><dt>地点或平台</dt><dd>${esc(activity.location)}</dd></div>` : ''}</dl>
    ${activity.html ? `<div class="prose">${activity.html}</div>` : ''}
    <div id="activity-signup"></div>
    ${!activity.signup.enabled && activity.registration && activity.phase !== 'ended' ? `<a class="button" href="${esc(activity.registration)}" target="_blank" rel="noopener noreferrer">前往报名</a>` : ''}
   </article>` : '<div class="empty"><h1>活动未找到</h1><p>活动可能尚未发布或已下线。</p></div>'}</section></div>`;
 if (activity) mountSignup(activity);
 const button = document.querySelector('#edit-activity');
 if (button) button.onclick = async () => {
  try { editActivity(await request(`${activityApi}/${activity.id}`), async () => location.reload()); }
  catch (error) { notice(error.message, true); }
 };
}

function editActivity(activity, onSaved) {
 const dialog = document.createElement('dialog');
 dialog.className = 'management-dialog activity-dialog';
 const published = activity?.status === 'published';
 dialog.innerHTML = `<form class="category-editor activity-editor">
  <div class="dialog-heading"><h2>${activity ? '编辑活动' : '发布活动'}</h2><button type="button" aria-label="关闭" data-close>×</button></div>
  <label>活动名称<input name="title" required maxlength="100" value="${esc(activity?.title)}"></label>
  <label>活动简介<textarea name="summary" rows="2" maxlength="240" placeholder="将在活动列表中展示，发布时必填">${esc(activity?.summary)}</textarea></label>
  <div class="form-columns"><label>开始时间（北京时间）<input name="start" type="datetime-local" value="${eventTimeInput(activity?.startsAt)}"></label>
  <label>结束时间（北京时间）<input name="end" type="datetime-local" value="${eventTimeInput(activity?.endsAt)}"></label></div>
  <div class="form-columns"><label>活动形式<select name="mode">${Object.entries(activityModes).map(([key, label]) => `<option value="${key}"${key === activity?.mode ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
   <label>地点或平台（选填）<input name="location" maxlength="120" value="${esc(activity?.location)}"></label></div>
  <fieldset class="activity-signup-settings"><legend>报名设置</legend>
   <label class="check-label"><input type="checkbox" name="signupEnabled" ${(activity?.signupEnabled ?? !activity) ? 'checked' : ''}> 启用站内报名</label>
   <div class="form-columns"><label>人数上限<input name="signupCapacity" type="number" min="1" max="100000" step="1" value="${esc(activity?.signupCapacity)}" placeholder="留空表示不限"></label>
   <label>报名截止（北京时间）<input name="signupDeadline" type="datetime-local" value="${eventTimeInput(activity?.signupDeadline)}"></label></div>
   <p class="help">截止时间留空时，报名在活动开始时截止。参与者可在活动结束前取消报名。</p>
   <label>备选报名链接（选填）<input name="registration" maxlength="500" value="${esc(activity?.registration)}" placeholder="关闭站内报名时显示此链接"></label>
  </fieldset>
  <label>活动正文（Markdown，选填）<textarea name="content" rows="6" maxlength="12000" placeholder="填写活动安排、参与方式或注意事项">${esc(activity?.content)}</textarea></label>
  <p class="dialog-error" role="alert"></p>
  <div class="dialog-actions"><button class="button secondary compact" type="button" data-close>取消</button>${published ? '<button class="button compact" type="submit" value="save">保存修改</button>' : '<button class="button secondary compact" type="submit" value="save">保存草稿</button><button class="button compact" type="submit" value="publish">发布活动</button>'}</div>
 </form>`;
 if (activity?.status === 'offline') dialog.querySelector('[value="save"]').textContent = '保存修改';
 document.body.append(dialog);
 dialog.onclose = () => dialog.remove();
 dialog.querySelectorAll('[data-close]').forEach(button => button.onclick = () => dialog.close());
 const form = dialog.querySelector('form');
 let saving = false;
 dialog.oncancel = event => { if (saving) event.preventDefault(); };
 form.onsubmit = async event => {
  event.preventDefault();
  const action = event.submitter?.value || 'save';
  const payload = Object.fromEntries(new FormData(form));
  const errorBox = dialog.querySelector('.dialog-error');
  saving = true;
  const controls = Array.from(form.elements);
  controls.forEach(control => { control.disabled = true; });
  try {
   const url = activity ? `${activityApi}/${activity.id}` : activityApi;
   const result = await request(url, json(activity ? 'PUT' : 'POST', { ...payload, signupEnabled: payload.signupEnabled === 'on', action, revision: activity?.revision }));
   dialog.close();
   await onSaved(result);
  } catch (error) {
   if (dialog.open) errorBox.textContent = error.message;
   else notice(error.message, true);
  } finally {
   saving = false;
   controls.forEach(control => { control.disabled = false; });
  }
 };
 dialog.showModal();
}

async function showActivityRoster(activity) {
 const url = `${activityApi}/${activity.id}/registrations`;
 const initial = await request(url);
 const dialog = document.createElement('dialog');
 dialog.className = 'management-dialog activity-dialog activity-roster';
 dialog.onclose = () => dialog.remove();
 function render(data) {
  dialog.innerHTML = `<div class="category-editor"><div class="dialog-heading"><h2>报名名单</h2><button type="button" aria-label="关闭" data-close>×</button></div>
   <p>${esc(data.title)} · ${data.total} 人已报名${data.capacity === null ? '' : ` / ${data.capacity} 人上限`}</p>
   ${data.items.length ? `<div class="table-wrap"><table class="manage-table"><thead><tr><th scope="col">用户</th><th scope="col">报名时间（北京时间）</th></tr></thead><tbody>${data.items.map(item => `<tr><td>${item.userslug ? `<a href="/user/${encodeURIComponent(item.userslug)}">${esc(item.username)}</a>` : esc(item.username)} <small>#${item.uid}</small></td><td>${eventDateTime.format(item.registeredAt)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><p>暂无报名记录。</p></div>'}
   <div class="dialog-actions">${data.pages > 1 ? `<button class="button secondary compact" type="button" data-page="${data.page - 1}" ${data.page === 1 ? 'disabled' : ''}>上一页</button><span>${data.page} / ${data.pages}</span><button class="button secondary compact" type="button" data-page="${data.page + 1}" ${data.page === data.pages ? 'disabled' : ''}>下一页</button>` : ''}<button type="button" class="button secondary compact" data-close>关闭</button></div>
   <p class="dialog-error" role="alert"></p></div>`;
  dialog.querySelectorAll('[data-close]').forEach(button => button.onclick = () => dialog.close());
  dialog.querySelectorAll('[data-page]:not(:disabled)').forEach(button => button.onclick = async () => {
   button.disabled = true;
   try { render(await request(url + '?page=' + button.dataset.page)); }
   catch (error) { dialog.querySelector('.dialog-error').textContent = error.message; button.disabled = false; }
  });
 }
 render(initial);
 document.body.append(dialog);
 dialog.showModal();
}

async function manageActivities(panel) {
 const { items } = await request(activityApi);
 panel.innerHTML = `<div class="cms-toolbar"><a class="text-link" href="/activities">查看活动汇总</a><button class="button compact" type="button" id="add-activity">发布活动</button></div>
  <div class="cms-list activity-management">${items.length ? items.map(activity => `<article class="cms-list-row" data-activity="${activity.id}">
   <div><h2>${esc(activity.title)}</h2><small>${eventRange(activity)}</small></div>
   <span class="status-pill ${activity.status === 'published' ? '' : 'off'}">${activityStates[activity.status]}${activity.pinned ? ' · 置顶' : ''}</span>
   <div class="table-actions"><button type="button" data-event-action="edit">编辑</button><button type="button" data-event-action="roster">报名名单（${activity.signupCount}）</button>${activity.status === 'published'
    ? `<a href="/activities/${activity.id}">查看</a><button type="button" data-event-action="${activity.pinned ? 'unpin' : 'pin'}">${activity.pinned ? '取消置顶' : '置顶'}</button><button type="button" data-event-action="unpublish">下线</button>`
    : '<button type="button" class="danger" data-event-action="delete">删除</button>'}</div></article>`).join('') : '<div class="empty"><h2>暂无活动</h2><p>点击“发布活动”填写活动信息，可先保存草稿。</p></div>'}</div>`;
 const refresh = async () => { await manageActivities(panel); notice('活动已保存'); };
 panel.querySelector('#add-activity').onclick = () => editActivity(null, refresh);
 panel.querySelector('.activity-management').onclick = async event => {
  const button = event.target.closest('[data-event-action]');
  if (!button) return;
  const activity = items.find(item => item.id === button.closest('[data-activity]').dataset.activity);
  const action = button.dataset.eventAction;
  if (action === 'delete' && !confirm(`永久删除「${activity.title}」？`)) return;
  if (action === 'unpublish' && !confirm(`下线「${activity.title}」？下线后可以重新发布。`)) return;
  button.disabled = true;
  try {
   const url = `${activityApi}/${activity.id}`;
   if (action === 'edit') editActivity(await request(url), refresh);
   else if (action === 'roster') await showActivityRoster(activity);
   else {
    await request(url, json('PUT', { action, revision: activity.revision }));
    await manageActivities(panel);
    notice({ delete: '活动已删除', unpublish: '活动已下线', pin: '活动已置顶', unpin: '已取消置顶' }[action]);
   }
  } catch (error) { notice(error.message, true); }
  finally { button.disabled = false; }
 };
}
