'use strict';

const board='/help-board';
const manage='/manage/help-board';
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateFormatter = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'short',day:'numeric',timeZone:'Asia/Shanghai'});
const date = time => dateFormatter.format(time);
const input=(name,value)=>`<input type="hidden" name="${name}" value="${esc(value)}">`;
const link=(href,label)=>`<a href="${esc(href)}">${esc(label)}</a>`;
const frame=html=>`<section class="help-board">${html}</section>`;
const options=(types,selected)=>types.map(type=>`<option${type===selected?' selected':''}>${esc(type)}</option>`).join('');
function authorLink(author) {
 return author?.userslug ? link('/user/'+encodeURIComponent(author.userslug),author.username) : '已注销成员';
}
function badges(item) {
 return `<span class="hb-kind">${esc(item.type)}</span>${item.pinned?' <span>置顶</span>':''} · ${item.closed?'已结束':'招募中'}${item.hidden?' · 已下架':''}`;
}
function controls(item,csrf,admin,from) {
 const btn=(action,label)=>`<button type="submit" name="action" value="${action}">${label}</button>`;
 const controls = [link(board+'/'+item.id+'/edit','编辑'),item.closed?btn('open','重新开放'):btn('close','结束招募')];
 if(admin) controls.push(item.pinned?btn('unpin','取消置顶'):btn('pin','置顶'),item.hidden?btn('restore','恢复展示'):btn('hide','下架'));
 const fields=input('csrf_token',csrf)+input('revision',item.revision)+input('from',from);
 return `<div class="hb-controls"><form method="post" action="${board}/${item.id}">${fields}${controls.join('')}</form>
 ${admin?`<details><summary>删除</summary><form method="post" action="${board}/${item.id}">${fields}${input('action','delete')}${input('confirm','delete')}<span>永久删除这条需求？</span><button>确认删除</button></form></details>`:''}</div>`;
}
exports.notice = message => frame(`<h1>${esc(message)}</h1>${link(board,'返回互助区')}`);
exports.list = function({rows,authors,admin,mine,category,query,types,current,pages,uid,csrf}) {
 const path=admin?manage:board;
 function url(changes) {
  const p=new URLSearchParams();
  for(const [name,value] of Object.entries({type:category,q:query,mine:mine?'1':'',...changes})) if(value) p.set(name,value);
  return path+(p.size?'?'+p:'');
 }
 return frame(`<header class="hb-heading"><div>${admin?link('/manage','运营后台'):''}<h1>${admin?'互助区管理':'互助区'}</h1><p>${admin?'管理社区发布的招募与需求。':'寻找项目伙伴，发布招募与有偿任务。'}</p></div><a class="button" href="${board}/new">${uid>0?'发布需求':'登录后发布'}</a></header>
 <div class="hb-filters"><nav aria-label="需求分类">${['',...types].map(t=>`<a href="${esc(url({type:t}))}"${t===category?' aria-current="page"':''}>${esc(t||'全部需求')}</a>`).join('')}</nav>
 <form method="get" action="${path}">${category?input('type',category):''}${mine?input('mine','1'):''}<input name="q" type="search" maxlength="120" aria-label="搜索需求" value="${esc(query)}" placeholder="搜索需求"><button>搜索</button></form></div>
 ${uid>0&&!admin?`<p class="hb-view">${link(url({mine:mine?'':'1'}),mine?'查看全部发布者':'只看我的发布')}</p>`:''}
 <div class="hb-list">${rows.map(item=>`<article><div class="hb-row"><div><div class="hb-meta">${badges(item)}</div><h2>${link(board+'/'+item.id,item.title)}</h2><p class="hb-meta">${authorLink(authors.get(item.uid))} · ${date(item.created)}</p></div>${item.reward?`<span class="hb-pay">报酬 · ${esc(item.reward)}</span>`:''}</div>${admin?controls(item,csrf,true,'manage'):''}</article>`).join('')||'<p class="hb-empty">暂无符合条件的需求。</p>'}</div>
 ${pages>1?`<nav class="hb-pages">${current>1?link(url({page:current-1}),'上一页'):''} ${current} / ${pages} ${current<pages?link(url({page:current+1}),'下一页'):''}</nav>`:''}`);
};
exports.form = (item,types,csrf) => frame(`<header class="hb-heading"><div>${link(board,'返回互助区')}<h1>${item.revision?'编辑需求':'发布需求'}</h1></div></header>
 <form class="hb-form" method="post" action="${item.revision?board+'/'+item.id:board}">${input('csrf_token',csrf)}${input('id',item.id)}${input('revision',item.revision)}${input('action','edit')}
 <label>需求标题<input required maxlength="120" name="title" value="${esc(item.title)}"></label>
 <div class="hb-fields"><label>分类<select name="type">${options(types,item.type)}</select></label><label>报酬（选填）<input name="reward" maxlength="160" placeholder="例如 800 元 / 件、按里程碑结算或面议" value="${esc(item.reward)}"></label></div>
 <label>详细说明<textarea required name="body" rows="12" maxlength="20000" placeholder="可用 Markdown 自由描述项目背景、需要的帮助、交付内容或组队计划。">${esc(item.body)}</textarea></label>
 <label>公开联系方式（选填）<input name="contact" maxlength="300" value="${esc(item.contact)}" placeholder="填写希望对方使用的联系方式"></label>
 <div><button class="button" type="submit">${item.revision?'保存修改':'发布需求'}</button></div></form>`);
exports.detail = (item,author,html,{admin,editable},csrf) => frame(`<div class="hb-back">${link(board,'返回互助区')}</div>
 <article class="hb-detail"><div class="hb-meta">${badges(item)}</div><h1>${esc(item.title)}</h1><p class="hb-meta">${authorLink(author)} · ${date(item.created)}</p>
 ${item.reward?`<p class="hb-pay">报酬 · ${esc(item.reward)}</p>`:''}<div class="prose">${html}</div>
 ${item.contact?`<p class="hb-contact"><strong>联系方式</strong> ${esc(item.contact)}</p>`:''}
 ${editable?controls(item,csrf,admin,'detail'):''}</article>`);
