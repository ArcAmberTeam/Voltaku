'use strict';
const cms=require('./cms-markup');
const siteBrand=require('./site-brand');
const escapeHtml=s=>String(s||'创客公社').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function scripts(path) {
 const editing = /\/(?:new|edit)\/?$/.test(path);
 const gallery = /^\/resources\/?$/.test(path);
 return (gallery ? '<script src="/assets/plugins/nodebb-plugin-maker-resources/public/gallery.js?v=cards1" defer></script>' :
  (editing ? '<script src="/assets/plugins/nodebb-plugin-maker-resources/public/cover-editor.js?v=6.0.3" defer></script>' : '') + '<script src="/assets/plugins/nodebb-plugin-maker-resources/public/resource-versions.js?v=split1" defer></script>') +
  '<script src="/assets/plugins/nodebb-plugin-maker-resources/public/app.js?v=split1" defer></script>';
}
module.exports = state => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>资源广场 · ${escapeHtml(state.siteTitle)}</title>${siteBrand.favicon()}<link rel="stylesheet" href="/assets/plugins/nodebb-plugin-maker-resources/public/style.css?v=6.0.3"><link rel="stylesheet" href="/assets/plugins/nodebb-plugin-maker-resources/public/gold-theme.css?v=6.0.3"><link rel="stylesheet" href="/assets/plugins/nodebb-plugin-maker-resources/public/community.css?v=6.0.3"><link rel="stylesheet" href="/assets/plugins/nodebb-plugin-maker-resources/public/resources-v2.css?v=6.0.3"><link rel="stylesheet" href="/assets/plugins/nodebb-plugin-maker-resources/public/gallery.css?v=6.0.3"><link rel="stylesheet" href="/assets/plugins/nodebb-plugin-maker-resources/public/cms.css?v=1"><link rel="stylesheet" href="/assets/plugins/nodebb-plugin-maker-resources/public/brand.css?v=type1"></head><body><a href="#app" class="skip-link">跳到主要内容</a><header class="topbar">${siteBrand(state)}<nav class="cms-site-nav" aria-label="站点导航">${cms.navigation(state.navigation?.filter(item => !/^\/write(?:[/?#]|$)/i.test(item.href)),state.path,`<a href="/">技术论坛</a><a href="/resources" class="active">资源广场</a>${state.isAdmin ? '<a href="/manage">运营后台</a>' : ''}`,`${state.navigation&&state.isAdmin?'<a href="/manage">运营后台</a>':''}`)}</nav><div id="account"></div></header><main id="app"><div class="loading">正在加载资源…</div></main><footer><span>${escapeHtml(state.siteTitle)} · 让每一次探索，都成为下一次创造的起点。</span><a href="/">返回技术论坛 ↗</a></footer><script id="maker-state" type="application/json">${JSON.stringify(state).replace(/</g,'\\u003c')}</script>${scripts(state.path)}</body></html>`;


