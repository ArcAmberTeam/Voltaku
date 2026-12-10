'use strict';

const db = nodebb.require('./src/database');
const meta = nodebb.require('./src/meta');
const user = nodebb.require('./src/user');
const pagesKey = 'maker:cms:pages';
const navKey = 'maker:cms:navigation';
const homeKey = 'maker:cms:homepage';
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const systemBlocks = ['intro', 'banners', 'boards', 'discussions'];
const defaultNavigation = [
 { label: '技术论坛', href: '/feed', enabled: true, newTab: false },
 { label: '资源广场', href: '/resources', enabled: true, newTab: false },
 { label: '全部分区', href: '/categories', enabled: true, newTab: false },
];

function fail(message, status = 400) {
 throw Object.assign(new Error(message), { status });
}

function field(value, max, label) {
 if (typeof value !== 'string' || value.trim().length > max) fail(`${label}最多 ${max} 个字符`);
 return value.trim();
}

function checkedSlug(value) {
 const slug = field(value, 60, '页面地址');
 if (!slugPattern.test(slug) || Object.hasOwn(Object.prototype, slug)) fail('请使用由小写字母、数字和单个连字符组成的页面地址');
 return slug;
}

function safeLink(value) {
 const link = field(value, 500, '链接');
 if (!link || /[\p{Cc}\\]/u.test(link)) fail('请输入有效链接');
 const internal = /^\/(?!\/)/.test(link);
 if (!internal && !/^https?:\/\//i.test(link)) fail('链接须以 /、https:// 或 http:// 开头');
 let url;
 try { url = new URL(link, 'http://maker.invalid'); } catch { fail('请输入有效链接'); }
 if (url.username || url.password) fail('链接不能包含登录凭据');
 if (internal) {
  if (url.origin !== 'http://maker.invalid' || url.pathname.startsWith('//')) fail('站内链接地址无效');
  const pathname = url.pathname.replace(/\/+$/, '');
  if (/^\/pages(?:\/|$)/i.test(pathname) && !/^\/pages\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(pathname)) fail('请选择有效的自定义页面地址');
  return (/^\/pages\//i.test(pathname) ? pathname : url.pathname) + url.search + url.hash;
 }
 return url.href;
}

function pageSlug(href) {
 if (!href.startsWith('/')) return null;
 return /^\/pages\/([a-z0-9-]+)\/?$/.exec(href.split(/[?#]/, 1)[0])?.[1] || null;
}

async function loadPage(slug) {
 if (typeof slug !== 'string' || slug.length > 60 || !slugPattern.test(slug)) return null;
 const value = await db.getObjectField(pagesKey, slug);
 return value ? JSON.parse(value) : null;
}

async function pageIndex() {
 const pages = await db.getObject(pagesKey);
 return Object.values(pages || {}).map(value => JSON.parse(value)).sort((a, b) => b.updated - a.updated);
}

async function visibleNavigation() {
 const value = await db.getObject(navKey);
 if (!value) return null;
 const entries = JSON.parse(value.data).filter(item => item.enabled);
 const slugs = [...new Set(entries.map(item => pageSlug(item.href)).filter(Boolean))];
 const pages = slugs.length ? (await db.getObjectFields(pagesKey, slugs) || {}) : {};
 return entries.filter(item => {
  const slug = pageSlug(item.href);
  return !slug || (Object.hasOwn(pages, slug) && pages[slug] && JSON.parse(pages[slug]).published);
 });
}

function defaultHome() {
 return systemBlocks.map(type => ({ id: type, type, enabled: true, title: '', content: '', label: '', href: '' }));
}

async function settings(key, defaults) {
 const value = await db.getObject(key);
 return value ? { revision: Number(value.revision), items: JSON.parse(value.data) } : { revision: 0, items: defaults };
}

function validateNavigation(items) {
 if (!Array.isArray(items) || items.length > 10) fail('页眉最多可添加 10 个菜单项');
 return items.map(item => {
  if (!item || typeof item.enabled !== 'boolean' || typeof item.newTab !== 'boolean') fail('菜单项设置无效');
  const label = field(item.label, 24, '菜单名称');
  if (!label) fail('请输入菜单名称');
  return { label, href: safeLink(item.href), enabled: item.enabled, newTab: item.newTab };
 });
}

function validateHome(items) {
 if (!Array.isArray(items) || items.length > 12 || !items.some(item => item?.enabled === true)) fail('首页最多可有 12 个模块，至少需要启用一个');
 const usedIds = new Set();
 const blocks = items.map(item => {
  if (!item || typeof item.enabled !== 'boolean') fail('首页模块无效');
  const isCustom = item.type === 'content';
  if (isCustom ? !/^[a-f0-9-]{36}$/.test(item.id) : !systemBlocks.includes(item.type) || item.id !== item.type) fail('首页模块无效');
  if (usedIds.has(item.id)) fail('首页模块不能重复');
  usedIds.add(item.id);
  const title = field(item.title, 100, '模块标题');
  const content = field(item.content, isCustom ? 12000 : 400, '模块内容');
  const label = field(item.label, 30, '按钮名称');
  const href = item.href ? safeLink(item.href) : '';
  if (!!label !== !!href) fail('请同时填写按钮名称和链接');
  if (isCustom && !title && !content) fail('自定义内容块至少需要标题或正文');
  return { id: item.id, type: item.type, enabled: item.enabled, title, content, label, href };
 });
 if (!systemBlocks.every(id => usedIds.has(id))) fail('系统模块可隐藏，请保留它们的配置');
 return blocks;
}

let writes = Promise.resolve();
function serialize(operation) {
 const result = writes.then(operation);
 writes = result.catch(() => {});
 return result;
}

async function homepage(render) {
 const config = await settings(homeKey, defaultHome());
 return Promise.all(config.items.filter(item => item.enabled).map(async item => ({
  ...item,
  ...(item.type === 'intro' ? { title: item.title || '技术交流社区', content: item.content || meta.config.description || '记录探索过程，让知识与创造在交流中积累。' } : {}),
  html: item.type === 'content' && item.content ? await render(item.content) : '',
 })));
}

function init({ router, guard, auth, requireAdmin, wrap, render, page }) {
 const prefix = '/api/maker/manage/cms';
 const adminRead = [...guard, requireAdmin];
 const adminWrite = [...auth, requireAdmin];

 router.get('/pages/:slug', ...guard, wrap(async (req, res) => {
  const record = await loadPage(req.params.slug);
  const preview = req.query.preview === '1';
  const isAdmin = preview && req.uid > 0 && await user.isAdministrator(req.uid);
  const edition = preview && isAdmin ? record?.draft : !preview ? record?.published : null;
  if (!edition) return page(req, res.status(404), { view: 'page', document: null });
  await page(req, res, { view: 'page', document: { title: edition.title, html: await render(edition.content), slug: record.slug, preview } });
 }));

 router.get(prefix + '/pages', ...adminRead, wrap(async (req, res) => {
  const items = (await pageIndex()).map(({ slug, draft, published, updated }) => ({ slug, title: draft.title, publishedTitle: published?.title || '', updated }));
  res.json({ items });
 }));
 router.get(prefix + '/pages/:slug', ...adminRead, wrap(async (req, res) => {
  const record = await loadPage(req.params.slug);
  if (!record) fail('页面不存在', 404);
  res.json(record);
 }));
 router.put(prefix + '/pages/:slug', ...adminWrite, wrap((req, res) => serialize(async () => {
  const slug = checkedSlug(req.params.slug);
  const record = await loadPage(slug);
  const { action, revision } = req.body;
  if (!['draft', 'publish', 'unpublish', 'delete'].includes(action)) fail('页面操作无效');
  if (revision !== (record?.revision || 0)) fail('页面已在其他窗口更新，刷新后再保存', 409);
  if (action === 'delete') {
   if (!record) fail('页面不存在', 404);
   if (record.published) fail('请先下线页面再删除', 409);
   await db.deleteObjectField(pagesKey, slug);
   return res.json({ ok: true });
  }
  if (!record && (await pageIndex()).length >= 50) fail('最多可创建 50 个自定义页面');
  if (action === 'unpublish' && !record?.published) fail('此页面尚未发布', 409);
  const draft = action === 'unpublish' ? record.draft : {
   title: field(req.body.title, 120, '页面标题'),
   content: field(req.body.content, 24000, '页面正文'),
  };
  if (!draft.title || (action === 'publish' && !draft.content)) fail('请输入页面标题和正文');
  const published = action === 'publish' ? draft : action === 'unpublish' ? null : record?.published || null;
  const next = { slug, draft, published, revision: revision + 1, updated: Date.now() };
  await db.setObjectField(pagesKey, slug, JSON.stringify(next));
  res.status(record ? 200 : 201).json(next);
 })));

 for (const [section, key, defaults, validate] of [
  ['navigation', navKey, defaultNavigation, validateNavigation],
  ['homepage', homeKey, defaultHome(), validateHome],
 ]) {
  router.get(`${prefix}/${section}`, ...adminRead, wrap(async (req, res) => res.json(await settings(key, defaults))));
  router.put(`${prefix}/${section}`, ...adminWrite, wrap((req, res) => serialize(async () => {
   const current = await settings(key, defaults);
   if (req.body.revision !== current.revision) fail('此设置已在其他窗口更新，刷新后再保存', 409);
   const next = { revision: current.revision + 1, items: validate(req.body.items) };
   await db.setObject(key, { revision: next.revision, data: JSON.stringify(next.items), updated: Date.now(), uid: req.uid });
   res.json(next);
  })));
 }
}

module.exports = { init, visibleNavigation, homepage, defaultNavigation, safeLink };
