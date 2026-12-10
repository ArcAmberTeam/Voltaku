'use strict';

const cmsApi = '/api/maker/manage/cms';
const cmsSection = name => '/manage?section=' + name;
const cmsBlockNames = {
 intro: '首页简介', banners: '轮播广告', boards: '分区索引', discussions: '讨论列表', content: '自定义内容',
};

function cmsUnsaved() {
 const warn = event => { event.preventDefault(); event.returnValue = ''; };
 return dirty => window[dirty ? 'addEventListener' : 'removeEventListener']('beforeunload', warn);
}

async function manageCmsPages(panel, query) {
 const slug = query.get('page');
 if (slug || query.get('new') === '1') {
  const record = slug ? await request(`${cmsApi}/pages/${encodeURIComponent(slug)}`) : null;
  editCmsPage(panel, record);
  return;
 }
 const { items } = await request(cmsApi + '/pages');
 panel.innerHTML = `<div class="cms-toolbar"><p>创建关于我们、投稿指南或社区规则等独立页面。</p><a class="button" href="${cmsSection('pages')}&amp;new=1">新建页面</a></div>
 <div class="cms-list">${items.length ? items.map(item => `
  <article class="cms-list-row"><div><h2>${esc(item.title)}</h2><small>/pages/${esc(item.slug)}</small></div>
   <span class="status-pill ${item.publishedTitle ? '' : 'off'}">${item.publishedTitle ? '已发布' : '未发布'}</span>
   <div class="table-actions"><a href="${cmsSection('pages')}&amp;page=${encodeURIComponent(item.slug)}">编辑</a>${item.publishedTitle ? `<a href="/pages/${encodeURIComponent(item.slug)}" target="_blank" rel="noopener">查看页面</a>` : ''}</div>
  </article>`).join('') : '<div class="empty"><p>还没有自定义页面。</p></div>'}</div>`;
}

function editCmsPage(panel, initialRecord) {
 let record = initialRecord;
 const changed = cmsUnsaved();
 panel.innerHTML = `<div class="cms-toolbar"><a class="text-link" href="${cmsSection('pages')}">返回页面列表</a><span id="cms-page-links"></span></div>
 <form class="settings-form cms-page-form">
  <label>页面标题<input name="title" required maxlength="120" value="${esc(record?.draft.title || '')}" placeholder="例如：社区规则"></label>
  <label>页面地址<span class="cms-slug"><span>/pages/</span><input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxlength="60" value="${esc(record?.slug || '')}" placeholder="community-rules" ${record ? 'readonly' : ''}></span></label>
  <p class="help">地址可用小写字母、数字和连字符，创建后固定。</p>
  <label>页面正文（Markdown）<textarea name="content" rows="15" maxlength="24000" placeholder="使用 ## 创建小标题，使用 [文字](链接) 添加链接。">${esc(record?.draft.content || '')}</textarea></label>
  <div class="cms-form-actions"><button class="button secondary" name="action" value="draft">保存草稿</button><button class="button" name="action" value="publish">发布到站点</button><button type="button" class="text-button" id="cms-unpublish" hidden>下线页面</button><button type="button" class="text-button" id="cms-delete" hidden>删除草稿</button></div>
  <p class="help">保存草稿后可预览。已发布页面继续展示上一次发布的正文，直到你重新发布。</p>
  <p class="cms-save-state" role="status"></p>
 </form>`;
 const form = panel.querySelector('form');
 const links = panel.querySelector('#cms-page-links');
 const unpublish = panel.querySelector('#cms-unpublish');
 const remove = panel.querySelector('#cms-delete');
 const status = form.querySelector('.cms-save-state');
 function refreshLinks() {
  if (!record) return;
  const url = '/pages/' + encodeURIComponent(record.slug);
  links.innerHTML = `<a href="${url}?preview=1" target="_blank" rel="noopener">预览已保存草稿</a>${record.published ? `<a href="${url}" target="_blank" rel="noopener">查看公开页</a>` : ''}`;
  unpublish.hidden = !record.published;
  remove.hidden = !!record.published;
 }
 form.oninput = () => { changed(true); status.textContent = '有未保存的修改'; };
 async function save(action) {
  const fields = form.elements;
  const slug = fields.slug.value.trim();
  const payload = { revision: record?.revision || 0, action, title: fields.title.value, content: fields.content.value };
  const controls = Array.from(form.elements);
  controls.forEach(control => { control.disabled = true; });
  try {
   const result = await request(`${cmsApi}/pages/${encodeURIComponent(slug)}`, json('PUT', payload));
   if (action === 'delete') {
    changed(false);
    location.href = cmsSection('pages');
    return;
   }
   record = result;
   history.replaceState(null, '', `${cmsSection('pages')}&page=${encodeURIComponent(record.slug)}`);
   fields.slug.readOnly = true;
   fields.title.value = record.draft.title;
   fields.content.value = record.draft.content;
   changed(false);
   refreshLinks();
   status.textContent = { draft: '草稿已保存', publish: '页面已发布', unpublish: '页面已下线，草稿已保留' }[action];
  } catch (error) {
   status.textContent = error.message;
  } finally {
   controls.forEach(control => { control.disabled = false; });
  }
 }
 form.onsubmit = event => { event.preventDefault(); save(event.submitter?.value || 'draft'); };
 unpublish.onclick = () => { if (confirm('下线此页面？将保留已保存的草稿，表单中未保存的修改会丢失。')) save('unpublish'); };
 remove.onclick = () => { if (confirm('永久删除此草稿？该操作无法恢复。')) save('delete'); };
 refreshLinks();
}

async function manageCmsLayout(panel, section) {
 const isHome = section === 'homepage';
 const url = `${cmsApi}/${section}`;
 const [data, { items: pages }] = await Promise.all([request(url), request(cmsApi + '/pages')]);
 const changed = cmsUnsaved();
 let revision = data.revision;
 let items = data.items;
 panel.innerHTML = `<div class="cms-toolbar"><p>${isHome ? '编辑模块、调整顺序或隐藏模块，保存后在论坛首页生效。' : '调整社区页眉中的菜单项。链接到尚未发布的自定义页面时，该菜单项会暂时隐藏。'}</p>
 <a class="text-link" href="/feed" target="_blank" rel="noopener">查看站点首页</a></div>
 <form class="cms-layout-form"><div class="cms-list" id="cms-layout-items"></div>
 <datalist id="cms-page-destinations">${pages.filter(page => page.publishedTitle).map(page => `<option value="/pages/${esc(page.slug)}">${esc(page.publishedTitle)}</option>`).join('')}</datalist>
 <div class="cms-form-actions"><button type="button" class="button secondary" data-add>${isHome ? '添加自定义内容块' : '添加菜单项'}</button><button class="button" type="submit">${isHome ? '保存首页编排' : '保存导航菜单'}</button><span class="cms-save-state" role="status"></span></div></form>`;
 const form = panel.querySelector('form');
 const rows = form.querySelector('#cms-layout-items');
 const status = form.querySelector('.cms-save-state');
 const add = form.querySelector('[data-add]');
 function markChanged() {
  changed(true);
  status.textContent = '有未保存的修改';
 }
 function renderItems(openIndex) {
  rows.innerHTML = items.map((item, index) => {
   const name = isHome ? (item.title || cmsBlockNames[item.type]) : (item.label || '新菜单项');
   const removable = !isHome || item.type === 'content';
   const order = `<div class="cms-order"><button type="button" data-action="up" ${index === 0 ? 'disabled' : ''}>上移</button><button type="button" data-action="down" ${index === items.length - 1 ? 'disabled' : ''}>下移</button>${removable ? '<button type="button" class="danger" data-action="remove">移除</button>' : ''}</div>`;
   const enabled = `<label class="check-label"><input type="checkbox" data-field="enabled" ${item.enabled ? 'checked' : ''}> ${isHome ? '在首页展示' : '在页眉展示'}</label>`;
   const link = `<label>${isHome ? '按钮链接（选填）' : '菜单链接'}<input data-field="href" list="cms-page-destinations" maxlength="500" placeholder="/pages/guide 或 https://…" value="${esc(item.href)}" ${isHome ? '' : 'required'}></label>`;
   if (!isHome) return `<section class="cms-config-row" data-index="${index}">
    <div class="cms-config-heading"><h2>${esc(name)}</h2>${order}</div>
    <div class="cms-config-grid"><label>菜单名称<input data-field="label" maxlength="24" required value="${esc(item.label)}"></label>${link}</div>
    <div class="cms-options">${enabled}<label class="check-label"><input type="checkbox" data-field="newTab" ${item.newTab ? 'checked' : ''}> 在新窗口打开</label></div></section>`;

   const description = item.type === 'content' ? '正文（支持 Markdown）' : item.type === 'intro' ? '首页简介（留空使用社区介绍）' : '模块说明（选填）';
   return `<section class="cms-config-row" data-index="${index}">
    <div class="cms-config-heading"><h2>${esc(name)}${item.title && item.title !== cmsBlockNames[item.type] ? `<small>${cmsBlockNames[item.type]}</small>` : ''}</h2>${order}</div>
    ${enabled}<details ${openIndex === index ? 'open' : ''}><summary>编辑模块内容</summary>
    <label>模块标题<input data-field="title" maxlength="100" value="${esc(item.title)}" placeholder="${item.type === 'intro' ? '技术交流社区' : '填写模块标题'}"></label>
    <label>${description}<textarea data-field="content" rows="${item.type === 'content' ? 7 : 3}" maxlength="${item.type === 'content' ? 12000 : 400}">${esc(item.content)}</textarea></label>
    <div class="cms-config-grid"><label>按钮名称（选填）<input data-field="label" maxlength="30" value="${esc(item.label)}"></label>${link}</div>
    ${item.type === 'banners' ? '<a class="text-link" href="/manage?section=banners">编辑轮播图片及顺序</a>' : ''}</details></section>`;
  }).join('') || '<div class="empty">当前没有菜单项，可以添加新的菜单链接。</div>';
  add.disabled = items.length >= (isHome ? 12 : 10);
 }
 rows.oninput = event => {
  const input = event.target;
  const field = input.dataset.field;
  if (!field) return;
  const row = input.closest('[data-index]');
  const item = items[Number(row.dataset.index)];
  item[field] = input.type === 'checkbox' ? input.checked : input.value;
  markChanged();
 };
 rows.onclick = event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const index = Number(button.closest('[data-index]').dataset.index);
  const [item] = items.splice(index, 1);
  const action = button.dataset.action;
  const next = action === 'up' ? index - 1 : index + 1;
  if (action !== 'remove') items.splice(next, 0, item);
  markChanged();
  renderItems(action === 'remove' ? null : next);
  rows.querySelector(`[data-index="${next}"] [data-action="${action}"]:enabled`)?.focus();
 };
 add.onclick = () => {
  items.push(isHome ? { id: crypto.randomUUID(), type: 'content', title: '', content: '', label: '', href: '', enabled: true } : { label: '', href: '', enabled: true, newTab: false });
  markChanged();
  renderItems(items.length - 1);
  rows.querySelector(`[data-index="${items.length - 1}"] input[data-field="${isHome ? 'title' : 'label'}"]`)?.focus();
 };
 form.onsubmit = async event => {
  event.preventDefault();
  const controls = Array.from(form.elements);
  const disabled = controls.filter(control => control.disabled);
  controls.forEach(control => { control.disabled = true; });
  try {
   const result = await request(url, json('PUT', { items, revision }));
   revision = result.revision;
   items = result.items;
   changed(false);
   renderItems();
   status.textContent = isHome ? '首页编排已保存' : '导航菜单已保存';
  } catch (error) {
   status.textContent = error.message;
  } finally {
   controls.forEach(control => { if (!disabled.includes(control)) control.disabled = false; });
  }
 };
 renderItems();
}
