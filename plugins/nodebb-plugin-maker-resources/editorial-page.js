'use strict';
const cms=require('./cms-markup');
const siteBrand=require('./site-brand');
const escape=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stylesheets = [
 ["/assets/plugins/nodebb-plugin-maker-resources/public/editorial.css?v=5.0.2"],
 ["/assets/plugins/nodebb-plugin-maker-resources/public/gold-theme.css?v=5.0.2"],
 ["/assets/plugins/nodebb-plugin-maker-resources/public/community.css?v=5.0.2"],
 ["/assets/plugins/nodebb-plugin-maker-resources/public/resources-v2.css?v=5.0.2", 'other'],
 ["/assets/plugins/nodebb-plugin-maker-resources/public/cms.css?v=1"],
 ["/assets/plugins/nodebb-plugin-maker-resources/public/brand.css?v=type1"],
 ["/assets/plugins/nodebb-plugin-maker-resources/public/activities.css?v=2"],
 ["/assets/plugins/nodebb-plugin-maker-resources/public/help-board.css?v=1", 'board']
];
function styles(state) {
 return stylesheets.filter(([, scope]) => {
  if (scope === 'board') return Boolean(state.boardHtml);
  if (scope === 'other') return !state.boardHtml;
  return true;
 }).map(([url]) => {
  return `<link rel="stylesheet" href="${url}">`;
 }).join('');
}
const viewScripts = {
 feed: ["community.js?v=5.0.7","banners.js?v=5.0.2"],
 activities: ["community.js?v=5.0.7","activities.js?v=3"],
 activity: ["community.js?v=5.0.7","activities.js?v=3"]
};
const managementScripts = {
 topics: ["management.js?v=5.0.2"],
 categories: ["management.js?v=5.0.2"],
 tools: ["management.js?v=5.0.2"],
 banners: ["banners.js?v=5.0.2"],
 users: ["members.js?v=5.0.2"],
 resources: ["resource-management.js?v=5.0.2"],
 activities: ["activities.js?v=3"],
 pages: ["cms-admin.js?v=1"],
 navigation: ["cms-admin.js?v=1"],
 homepage: ["cms-admin.js?v=1"]
};
function editorialScripts(state) {
 if (state.view === 'page') return '';
 const dependencies = state.view === 'manage' ? managementScripts[state.section || 'overview'] : viewScripts[state.view];
 const files = [...(Array.isArray(dependencies) ? dependencies : []), 'editorial.js?v=routes1'];
 const data = JSON.stringify(state).replace(/</g,'\\u003c');
 return '<script id="editorial-state" type="application/json">'+data+'</script>' +
  files.map(file => '<script defer src="/assets/plugins/nodebb-plugin-maker-resources/public/'+file+'"></script>').join('');
}
module.exports=state=>`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(state.siteTitle)} · ${state.view==='page'?(state.document?.title?escape(state.document.title):'页面未找到'):state.view==='activity'?escape(state.activity?.title||'活动未找到'):state.view==='activities'?'社区活动':state.view==='manage'?'运营后台':state.view==='write'?'图文创作':'技术与创造'}</title>${siteBrand.favicon()}${styles(state)}</head><body><a href="#editorial-app" class="skip-link">跳到主要内容</a><header class="site-header">${siteBrand(state)}<nav class="cms-site-nav" aria-label="站点导航">${cms.navigation(state.navigation,state.path,`<a href="/feed" class="${state.view==='feed'?'active':''}">技术论坛</a><a href="/resources">资源广场</a>`,`${state.navigation?.some(item=>item.href==='/activities')?'':'<a href="/activities" class="activity-mobile-link">社区活动</a>'}`)}</nav><div class="account">${state.isAdmin?'<a href="/manage">运营后台</a>':''}${state.uid?`<a href="/user/${encodeURIComponent(state.user.userslug)}" class="user-chip">${escape(state.user.username)}</a>`:'<a href="/login">登录</a>'}<a class="button compact" href="/write">＋ 写帖子</a></div></header><main id="editorial-app">${state.boardHtml || (state.view==='page'?cms.page(state):'<div class="empty">正在加载…</div>')}</main><footer>分享探索过程，连接每一份创造。<span>${escape(state.siteTitle)} · 技术论坛与资源广场</span></footer>${editorialScripts(state)}</body></html>`;
