'use strict';
const MODEL_FORMATS=['stl','3mf','obj','step','iges','blend','f3d','scad'];
const normalize=s=>String(s||'').normalize('NFKC').trim().toLocaleLowerCase();
function tags(value){const unique=new Map();for(const label of String(value||'').split(/[,，]/).map(s=>s.trim()).filter(Boolean)){const key=normalize(label);if(!unique.has(key))unique.set(key,label);}return [...unique.values()];}
function formats(files){return [...new Set(files.map(f=>{let ext=String(f.name).split('.').at(-1).toLowerCase();return ext==='stp'?'step':ext==='igs'?'iges':ext;}).filter(ext=>MODEL_FORMATS.includes(ext)))];}
function filterResources(items,query){
 const invalid=message=>{throw Object.assign(Error(message),{status:400});};
 const format=normalize(query.format);if(format&&!MODEL_FORMATS.includes(format))invalid('模型格式无效');
 const selectedTags=(Array.isArray(query.tag)?query.tag:[query.tag]).filter(v=>v!==undefined).map(v=>{if(typeof v!=='string'||v.length>80)invalid('标签无效');return normalize(v);}).filter(Boolean);if(selectedTags.length>10)invalid('最多同时筛选 10 个标签');
 function limit(value){if(value===undefined||value==='')return null;if(typeof value!=='string'||!/^\d{1,10}$/.test(value))invalid('下载量需要填写非负整数');return Number(value);}
 const min=limit(query.minDownloads)??0,max=limit(query.maxDownloads);if(max!==null&&max<min)invalid('最高下载量不能小于最低下载量');
 const q=typeof query.q==='string'?normalize(query.q.slice(0,100)):'';
 let scoped=items.filter(r=>(!query.type||r.type===query.type)&&(!q||normalize(r.title+' '+r.description+' '+r.tags).includes(q)));
 const matchesTags=row=>selectedTags.every(t=>tags(row.tags).some(s=>normalize(s)===t)),matchesRange=row=>row.downloads>=min&&(max===null||row.downloads<=max);
 const formatCounts=new Map(),tagCounts=new Map();for(const row of scoped.filter(r=>matchesTags(r)&&matchesRange(r)))for(const f of formats(row.files))formatCounts.set(f,(formatCounts.get(f)||0)+1);
 scoped=scoped.filter(r=>(!format||formats(r.files).includes(format))&&matchesTags(r)&&matchesRange(r));
 for(const row of scoped)for(const label of tags(row.tags)){const k=normalize(label),old=tagCounts.get(k);tagCounts.set(k,{value:old?.value||label,count:(old?.count||0)+1});}
 const sort=query.sort||'newest';if(!['newest','updated','downloads'].includes(sort))invalid('排序方式无效');
 const field=sort==='downloads'?'downloads':sort==='updated'?'updated':'timestamp';scoped.sort((a,b)=>Number(b[field])-Number(a[field])||Number(b.id)-Number(a.id));
 return {items:scoped,facets:{formats:MODEL_FORMATS.filter(f=>formatCounts.has(f)).map(value=>({value,count:formatCounts.get(value)})),tags:[...tagCounts.values()].sort((a,b)=>b.count-a.count||a.value.localeCompare(b.value,'zh-CN')).slice(0,30)}};
}
module.exports={formats,tags,filterResources};
