'use strict';

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
 '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

function navigation(entries, path, fallback, extraLinks = '') {
 entries = entries?.filter(item => item.href.split(/[?#]/, 1)[0].replace(/\/$/, '') !== '/categories');
 const current = path === '/' ? '/feed' : path.replace(/\/$/, '');
 function render({ label, href, newTab }) {
  const target = href.split('#', 1)[0].replace(/\/$/, '') || '/feed';
  const active = target === current || (target === '/resources' && current.startsWith('/resources/'));
  return `<a href="${escape(href)}"${active ? ' class="active" aria-current="page"' : ''}${newTab ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escape(label)}</a>`;
 }
 const isSupport = entry => entry.href.split(/[?#]/, 1)[0].replace(/\/$/, '') === '/support';
 const support = entries?.find(isSupport);
 const links = entries ? entries.filter(entry => !isSupport(entry)).map(render).join('') : fallback;
 const board = entries?.some(item => item.href === '/help-board') ? '' : render({ label: '互助区', href: '/help-board' });
 return links + board + extraLinks + (support ? render(support) : '');
}

function page(state) {
 const document = state.document;
 if (!document) return '<div class="empty"><h1>页面未找到</h1><p>该页面可能尚未发布或已下线。</p><a class="button secondary" href="/feed">返回首页</a></div>';
 const edit = state.isAdmin ? `<a class="text-link" href="/manage?section=pages&amp;page=${encodeURIComponent(document.slug)}">编辑页面</a>` : '';
 return `<div class="reading-breadcrumb"><a href="/feed">首页</a><span>/</span><span>${escape(document.title)}</span>${edit}</div>
 <article class="reading-article cms-document">${document.preview ? '<p class="cms-preview-label">草稿预览 · 仅管理员可见</p>' : ''}<header><h1>${escape(document.title)}</h1></header><div class="prose">${document.html}</div></article>`;
}

module.exports = { navigation, page };
