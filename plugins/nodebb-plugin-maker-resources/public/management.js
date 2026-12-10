'use strict';

async function manageCategories(panel) {
 const data = await request('/api/maker/manage/categories');
 const rows = data.items;
 const options = (items, selected) => items.map(c=>`<option value="${c.cid}" ${Number(selected)===c.cid?'selected':''}>${'　'.repeat(c.depth)}${c.isSection?'▦ ':''}${esc(c.name)}${c.disabled?'（已停用）':''}</option>`).join('');
 panel.innerHTML = `<div class="category-intro"><div><h2>搭建社区的内容结构</h2><p>分区用于归类，板块用于发帖。可设置多级结构，调整同级显示顺序。</p></div><div class="category-toolbar"><button class="button secondary compact" id="add-section">＋ 新建分区</button><button class="button compact" id="add-board">＋ 新建板块</button></div></div>
 <div class="category-stats"><span><b>${rows.filter(c=>c.isSection).length}</b> 个分区</span><span><b>${rows.filter(c=>!c.isSection).length}</b> 个板块</span><span><b>${rows.filter(c=>c.disabled).length}</b> 个已停用</span><a href="/admin/manage/categories">系统板块设置 ↗</a></div>
 <div class="manage-filter"><input id="category-search" aria-label="搜索板块" placeholder="按名称搜索板块或分区"><label>显示 <select id="category-status"><option value="all">全部状态</option><option value="enabled">已启用</option><option value="disabled">已停用</option></select></label></div>
 <div class="table-wrap"><table class="manage-table category-table"><thead><tr><th>分区 / 板块</th><th>类型与状态</th><th>内容</th><th>同级排序</th><th>管理</th></tr></thead><tbody id="category-rows"></tbody></table></div>
 <p class="help">停用只影响当前板块，子板块需单独管理。停用保留数据，可随时重新启用；删除仅限已停用且无帖子、无子板块的空板块。</p>
 <div class="category-bottom"><form id="resource-category-form" class="settings-form"><h2>资源发布位置</h2><p>新发布的模型、项目和文档会在此板块自动创建讨论帖，已有资源保持原位置。</p><label>关联讨论板块<select name="cid" required>${options(rows.filter(c=>!c.disabled&&!c.isSection),data.resourceCid)}</select></label><button class="button compact">保存发布位置</button></form><div class="settings-form"><h2>按板块管理权限</h2><p>每行的“权限”可设置游客、注册成员及用户组的浏览、发帖、回复、上传等权限；“版主”可管理对应板块的版主。</p><a class="text-link" href="/admin/manage/privileges">全局与板块权限 ↗</a><a class="text-link" href="/admin/manage/admins-mods">管理员与版主 ↗</a><p class="help">新建板块采用论坛默认权限：游客可阅读，注册成员可参与。调整父级不会自动复制权限。</p></div></div>`;
 function draw() {
  const q=panel.querySelector('#category-search').value.trim().toLowerCase(), status=panel.querySelector('#category-status').value;
  const filtered=rows.filter(c=>c.name.toLowerCase().includes(q)&&(status==='all'||(status==='disabled'?c.disabled:!c.disabled)));
  panel.querySelector('#category-rows').innerHTML=filtered.map(c=>{
   const siblings=rows.filter(s=>s.parentCid===c.parentCid), index=siblings.findIndex(s=>s.cid===c.cid);
   const parent=rows.find(p=>p.cid===c.parentCid);
   return `<tr class="${c.disabled?'category-disabled':''}"><td><div class="category-name" style="padding-left:${Math.min(c.depth,5)*18}px"><span class="board-icon" style="background:${/^#[a-f\d]{6}$/i.test(c.bgColor)?c.bgColor:'#38735f'};color:${/^#[a-f\d]{6}$/i.test(c.color)?c.color:'#ffffff'}">${c.isSection?'▦':'▤'}</span><div><a href="/feed?cid=${c.cid}">${esc(c.name)}</a><small>${parent?'上级：'+esc(parent.name):'顶层'} · ID ${c.cid}${c.cid===data.resourceCid?' · 资源发布板块':''}</small></div></div></td><td><span class="status-pill">${c.isSection?'分区':'板块'}</span><span class="status-pill ${c.disabled?'off':''}">${c.disabled?'已停用':'已启用'}</span></td><td>${c.topic_count||0} 帖子<small>${c.post_count||0} 条内容</small></td><td><div class="table-actions"><button data-order="up" data-cid="${c.cid}" aria-label="上移 ${esc(c.name)}" ${index===0?'disabled':''}>↑</button><span>${index+1}</span><button data-order="down" data-cid="${c.cid}" aria-label="下移 ${esc(c.name)}" ${index===siblings.length-1?'disabled':''}>↓</button></div></td><td><div class="table-actions"><button data-edit="${c.cid}">编辑</button><button data-child="${c.cid}">添加子板块</button><a href="/admin/manage/privileges/${c.cid}">权限 ↗</a><a href="/admin/manage/categories/${c.cid}">版主 / 高级 ↗</a><button data-toggle="${c.cid}">${c.disabled?'启用':'停用'}</button>${c.disabled?`<button class="danger" data-delete="${c.cid}">删除空板块</button>`:''}</div></td></tr>`;
  }).join('')||'<tr><td colspan="5"><div class="empty">没有匹配的板块。</div></td></tr>';
 }
 const payload=c=>({...c,isSection:!!c.isSection,disabled:!!c.disabled});
 const refresh=async()=>{await manageCategories(panel);notice('板块设置已保存。');};
 function edit(row={name:'',description:'',parentCid:0,order:rows.filter(c=>!c.parentCid).length+1,icon:'fa-comments',bgColor:'#326c58',color:'#ffffff',isSection:0,disabled:0}) {
  const excluded=new Set(row.cid?[row.cid]:[]); let changed=true;
  while(changed){changed=false;for(const c of rows)if(excluded.has(c.parentCid)&&!excluded.has(c.cid)){excluded.add(c.cid);changed=true;}}
  const modal=document.createElement('dialog');modal.className='management-dialog';
  modal.innerHTML=`<form class="category-editor"><div class="dialog-heading"><div><span class="eyebrow">COMMUNITY STRUCTURE</span><h2>${row.cid?'编辑板块设置':row.isSection?'新建分区':'新建板块'}</h2></div><button type="button" id="close-dialog" aria-label="关闭">×</button></div><label>名称<input name="name" required maxlength="80" value="${esc(row.name)}" placeholder="例如：硬件创作 / 电子与嵌入式"></label><div class="form-columns"><label>类型<select name="isSection"><option value="0" ${!row.isSection?'selected':''}>板块 · 用于发帖讨论</option><option value="1" ${row.isSection?'selected':''}>分区 · 用于组织子板块</option></select></label><label>上级分区 / 板块<select name="parentCid"><option value="0">无 · 顶层</option>${options(rows.filter(c=>!excluded.has(c.cid)),row.parentCid)}</select></label></div><label>介绍<textarea name="description" maxlength="1000" rows="3" placeholder="说明讨论范围和发布建议">${esc(row.description)}</textarea></label><div class="form-columns"><label>同级位置<input name="order" type="number" min="1" max="10000" required value="${row.order||1}"></label><label>图标<select name="icon">${[...new Set([row.icon||'fa-comments','fa-comments','fa-folder','fa-microchip','fa-cubes','fa-code','fa-book','fa-flask','fa-wrench','fa-bullhorn','fa-lightbulb-o'])].map(icon=>`<option value="${esc(icon)}" ${row.icon===icon?'selected':''}>${esc(({'fa-comments':'讨论','fa-folder':'分区文件夹','fa-microchip':'电子芯片','fa-cubes':'模型','fa-code':'代码','fa-book':'文档','fa-flask':'实验','fa-wrench':'工具','fa-bullhorn':'公告','fa-lightbulb-o':'创意'})[icon]||icon)}</option>`).join('')}</select></label></div><div class="form-columns color-fields"><label>背景颜色<input type="color" name="bgColor" value="${esc(row.bgColor)}"></label><label>图标颜色<input type="color" name="color" value="${esc(row.color)}"></label></div><label class="check-label"><input type="checkbox" name="disabled" ${row.disabled?'checked':''}> 停用当前板块（保留内容）</label><p class="help">分区在图文首页汇总子板块内容，不会出现在发帖目标中。调整层级不改变现有权限。</p><div class="dialog-error" role="alert"></div><div class="dialog-actions"><button type="button" id="cancel-dialog" class="button secondary compact">取消</button><button class="button compact" type="submit">${row.cid?'保存修改':'创建'}</button></div></form>`;
  document.body.append(modal);modal.showModal();
  modal.onclose=()=>modal.remove();modal.querySelector('#close-dialog').onclick=()=>modal.close();modal.querySelector('#cancel-dialog').onclick=()=>modal.close();
  const form=modal.querySelector('form');form.elements.parentCid.onchange=()=>{form.elements.order.value=rows.filter(c=>c.parentCid===Number(form.elements.parentCid.value)&&c.cid!==row.cid).length+1;};
  form.onsubmit=async e=>{e.preventDefault();const f=form.elements;const button=form.querySelector('[type=submit]');button.disabled=true;try{await request('/api/maker/manage/categories'+(row.cid?'/'+row.cid:''),json(row.cid?'PUT':'POST',{name:f.name.value,description:f.description.value,parentCid:Number(f.parentCid.value),order:Number(f.order.value),icon:f.icon.value,bgColor:f.bgColor.value,color:f.color.value,isSection:f.isSection.value==='1',disabled:f.disabled.checked}));modal.close();await refresh();}catch(err){modal.querySelector('.dialog-error').textContent=err.message;button.disabled=false;}};
 }
 panel.querySelector('#add-board').onclick=()=>edit();
 panel.querySelector('#add-section').onclick=()=>edit({name:'',description:'',parentCid:0,order:rows.filter(c=>!c.parentCid).length+1,icon:'fa-folder',bgColor:'#326c58',color:'#ffffff',isSection:1,disabled:0});
 panel.querySelector('#category-search').oninput=draw;panel.querySelector('#category-status').onchange=draw;
 panel.querySelector('#category-rows').onclick=async e=>{
  const button=e.target.closest('button');if(!button)return;
  const cid=Number(button.dataset.edit||button.dataset.child||button.dataset.toggle||button.dataset.delete||button.dataset.cid);const row=rows.find(c=>c.cid===cid);if(!row)return;
  if(button.dataset.edit){edit(row);return;}
  if(button.dataset.child){edit({name:'',description:'',parentCid:cid,order:rows.filter(c=>c.parentCid===cid).length+1,icon:'fa-comments',bgColor:row.bgColor,color:row.color,isSection:0,disabled:0});return;}
  if(button.dataset.toggle&&!row.disabled&&!confirm(`停用“${row.name}”？保留帖子和子板块，子板块状态不变。`))return;
  let name;if(button.dataset.delete){name=prompt(`永久删除空板块“${row.name}”。有内容时会拒绝删除。请输入完整名称确认：`);if(name===null)return;}
  button.disabled=true;
  try{if(button.dataset.order)await request(`/api/maker/manage/categories/${cid}/reorder`,json('POST',{direction:button.dataset.order}));else if(button.dataset.delete)await request(`/api/maker/manage/categories/${cid}`,json('DELETE',{name}));else await request(`/api/maker/manage/categories/${cid}`,json('PUT',{...payload(row),disabled:!row.disabled}));await refresh();}catch(err){notice(err.message,true);button.disabled=false;}
 };
 panel.querySelector('#resource-category-form').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;try{await request('/api/maker/manage/resource-category',json('PUT',{cid:Number(e.target.elements.cid.value)}));await refresh();}catch(err){notice(err.message,true);button.disabled=false;}};
 draw();
}

function manageTools(panel) {
 const groups=[
  ['成员与权限',[['用户管理','搜索成员、编辑资料、封禁与解禁','/admin/manage/users'],['用户组','管理成员分组与组设置','/admin/manage/groups'],['管理员与版主','分配社区管理职责','/admin/manage/admins-mods'],['访问权限','配置全局、板块和用户组权限','/admin/manage/privileges']]],
  ['内容与审核',[['板块与分区','管理社区层级、排序和资源发布位置','/manage?section=categories'],['待审核帖子','审核待发布的主题与回复','/post-queue'],['标签管理','整理讨论主题的标签','/admin/manage/tags'],['上传文件','查看和管理论坛上传文件','/admin/manage/uploads']]],
  ['站点与运行',[['导航菜单','调整论坛导航链接及顺序','/admin/settings/navigation'],['注册与账号','设置注册方式与账号规则','/admin/settings/user'],['发帖规则','设置长度、间隔和内容规则','/admin/settings/post'],['邮件服务','配置通知和账号邮件','/admin/settings/email'],['论坛主题','设置原生论坛页面主题','/admin/appearance/themes'],['管理日志','查看管理操作记录','/admin/advanced/events'],['运行日志','查看系统日志排查问题','/admin/advanced/logs'],['运行概况','查看系统统计与状态','/admin/dashboard']]],
 ];
 panel.innerHTML=`<div class="category-intro"><div><h2>社区管理工具箱</h2><p>集中访问完整管理能力。标记 ↗ 的入口使用论坛系统后台，必要时会要求再次验证管理员身份。</p></div></div>${groups.map(([title,items])=>`<section class="tool-section"><h2>${title}</h2><div class="tool-grid">${items.map(([name,description,url])=>`<a class="action-card" href="${url}"><h3>${name} <span>↗</span></h3><p>${description}</p></a>`).join('')}</div></section>`).join('')}`;
}

async function moveTopicDialog(tid, afterSave) {
 const {items}=await request('/api/maker/manage/categories');
 const dialog=document.createElement('dialog');dialog.className='management-dialog';
 dialog.innerHTML=`<form class="category-editor"><h2>移动帖子到其他板块</h2><label>目标板块<select name="cid" required>${items.filter(c=>!c.disabled&&!c.isSection).map(c=>`<option value="${c.cid}">${'　'.repeat(c.depth)}${esc(c.name)}</option>`).join('')}</select></label><p class="help">回复与图文封面保持不变，移动后使用目标板块的访问权限。</p><div class="dialog-error" role="alert"></div><div class="dialog-actions"><button type="button" class="button secondary compact">取消</button><button type="submit" class="button compact">确认移动</button></div></form>`;
 document.body.append(dialog);dialog.showModal();dialog.onclose=()=>dialog.remove();dialog.querySelector('[type=button]').onclick=()=>dialog.close();
 dialog.querySelector('form').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('[type=submit]');button.disabled=true;try{await request(`/api/maker/manage/topics/${tid}/move-category`,json('POST',{cid:Number(e.target.elements.cid.value)}));dialog.close();await afterSave();notice('帖子已移动。');}catch(err){dialog.querySelector('.dialog-error').textContent=err.message;button.disabled=false;}};
}
