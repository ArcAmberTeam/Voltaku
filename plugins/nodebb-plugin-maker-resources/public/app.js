'use strict';
const state=JSON.parse(document.querySelector('#maker-state').textContent);
const app=document.querySelector('#app');
const types={model:'模型库',project:'开源项目',code:'代码工具',document:'文档教程'};
const symbols={model:'⬡',project:'⌘',code:'</>',document:'▤'};
const licenses=['CC0-1.0','CC-BY-4.0','CC-BY-SA-4.0','MIT','Apache-2.0','GPL-3.0','保留所有权利'];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const size=n=>n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:`${(n/1048576).toFixed(1)} MB`;
const date=n=>new Date(Number(n)).toLocaleDateString('zh-CN');
const tags=s=>String(s||'').split(/[,，]/).map(s=>s.trim()).filter(Boolean).slice(0,5);
async function request(url,options={}) {const res=await fetch(url,{...options,headers:{'x-csrf-token':state.csrf,...options.headers}});let data;try{data=await res.json();}catch{throw Error('请求失败，请登录后重试');}if(!res.ok)throw Error(data.error||data.status?.message||'操作失败');return data;}
function error(message){let e=document.querySelector('#message');if(!e){e=document.createElement('div');e.id='message';e.className='message';e.setAttribute('role','alert');app.prepend(e);}e.textContent=message;e.scrollIntoView({block:'nearest'});}
document.querySelector('#account').innerHTML=state.user?`<a class="avatar" href="/user/${encodeURIComponent(state.user.userslug)}">${esc(state.user.username.slice(0,1).toUpperCase())}</a><a href="/user/${encodeURIComponent(state.user.userslug)}">${esc(state.user.username)}</a>`:'<a href="/login">登录</a><a class="button small" href="/register">加入社区</a>';
function artwork(row,large=false){return Number(row.cover)?`<div class="art ${row.coverKind==='auto'?'auto-cover':'manual-cover'} ${large?'large':''}"><img src="/api/maker/resources/${row.id}/cover?release=${row.releaseId||'legacy'}" alt="${esc(row.title)}" loading="lazy"></div>`:`<div class="art ${esc(row.type)} ${large?'large':''}"><div class="grid-pattern"></div><span class="art-symbol">${esc(symbols[row.type])}</span><span class="art-label">${esc(types[row.type])} / ${esc(row.version)}</span></div>`;}
const releaseLabels={approved:'已发布',pending:'待审核',rejected:'已退回',withdrawn:'已撤回'};
function releaseBadge(status){return `<span class="release-badge ${status}">${esc(releaseLabels[status]||status)}</span>`;}
const resourcePath=location.pathname.replace(/\/$/, '');
const match=resourcePath.match(/^\/resources\/(\d+)(\/edit)?$/);
(resourcePath==='/resources/new'?resourceEditor():match?match[2]?resourceEditor(match[1]):resourceDetail(match[1]):resourceGallery()).catch(err=>error(err.message));
