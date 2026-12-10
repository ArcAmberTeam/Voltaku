'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const core=p=>nodebb.require(p);
const db=core('./src/database'),user=core('./src/user'),topics=core('./src/topics'),posts=core('./src/posts'),categories=core('./src/categories'),privileges=core('./src/privileges'),api=core('./src/api'),meta=core('./src/meta');
const sharp=core('sharp'),sanitize=core('sanitize-html'),tx=core('./src/translator'),nconf=core('nconf');
const {generateToken}=core('./src/middleware/csrf');
const upload=core('./src/middleware/multer');
const shell=require('./editorial-page');
const cms=require('./cms');
const mediaRoot=path.resolve(nconf.get('base_dir'),'../runtime/editor-images');
const text=(v,n=200)=>typeof v==='string'?v.trim().slice(0,n):'';
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const wrap=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){res.status(e.status||400).json({error:await tx.translate(e.message,meta.config.defaultLang)});}};
const clean=html=>sanitize(html,{allowedTags:['p','br','h1','h2','h3','h4','strong','em','del','blockquote','ul','ol','li','pre','code','hr','a','img','table','thead','tbody','tr','th','td'],allowedAttributes:{a:['href','title','target','rel'],img:['src','alt','title'],code:['class']},allowedSchemes:['http','https'],allowProtocolRelative:false,transformTags:{a:sanitize.simpleTransform('a',{rel:'nofollow noopener noreferrer'})}});
async function render(content){return clean((await posts.parsePost({content,uid:0})).content);}
const plain=html=>core('html-to-text').convert(html,{wordwrap:false,selectors:[{selector:'img',format:'skip'},{selector:'hr',format:'skip'},{selector:'a',options:{ignoreHref:true}}]}).replace(/\s+/g,' ').trim();
async function readable(tid,uid,includeDeleted=false){
 if(!/^\d+$/.test(String(tid)))throw fail('帖子不存在',404);
 const topic=await topics.getTopicData(tid);
 if(!topic || (!includeDeleted&&(topic.deleted||topic.scheduled)) || !await privileges.topics.canRead(tid,uid))throw fail('帖子不存在或没有访问权限',404);
 return topic;
}
async function articleText(topic) {
 const post = await posts.getPostFields(topic.mainPid, ['content','sourceContent']);
 const content = post.sourceContent || post.content || '';
 const parsed = await render(content);
 const text = plain(parsed);
 return {content, parsed, excerpt:text.slice(0,160), readingMinutes:Math.max(1,Math.ceil(text.length/450))};
}
async function article(topic,uid,full=false,extraData,preview){
 const [extra,post,author,category]=await Promise.all([extraData === undefined ? db.getObject(`maker:article:${topic.tid}`) : extraData,preview || articleText(topic),user.getUserFields(topic.uid,['username','userslug','picture']),categories.getCategoryFields(topic.cid,['name','bgColor'])]);
 const { content, parsed, excerpt, readingMinutes } = post;
 const data={tid:topic.tid,cid:topic.cid,title:core('validator').unescape(topic.title),summary:extra?.summary||excerpt,coverId:extra?.coverId||'',coverStyle:extra?.coverStyle||'side',showCover:extra?.showCover!=='0',featured:!!Number(extra?.featured),timestamp:topic.timestamp,lastposttime:topic.lastposttime||topic.timestamp,postcount:topic.postcount,viewcount:topic.viewcount,pinned:!!topic.pinned,locked:!!topic.locked,deleted:!!topic.deleted,author,category,readingMinutes};
 if(full){data.html=parsed;data.content=content;data.canEdit=uid>0&&await privileges.topics.canEdit(topic.tid,uid);}
 return data;
}
async function categoryList(uid,writing=false){
 const cids=await categories.getCidsByPrivilege('categories:cid',uid,writing?'topics:create':'find');
 const rows=(await categories.getCategoriesFields(cids,['cid','name','bgColor','disabled','isSection','parentCid','order'])).filter(c=>Number(c.cid)>0&&!c.disabled);
 const ordered=require('./management').tree(rows);return writing?ordered.filter(c=>!c.isSection):ordered;
}
function validate(body){const data={title:text(body.title,120),summary:text(body.summary,240),content:text(body.content,Math.min(Number(meta.config.maximumPostLength)||32767,100000)),cid:Number(body.cid),coverId:text(body.coverId,50),coverStyle:text(body.coverStyle,10)||'side',showCover:body.showCover===false||body.showCover==='0'?'0':'1'};if(!['side','wide','none'].includes(data.coverStyle))throw fail('封面版式无效');if(!Number.isInteger(data.cid)||data.cid<=0)throw fail('请选择分区');return data;}
async function coverAllowed(id,uid,tid){if(!id)return;const image=await db.getObject(`maker:image:${id}`);if(!image||(!await user.isAdministrator(uid)&&Number(image.uid)!==uid))throw fail('不能使用这张封面',403);if(Number(image.tid)&&String(image.tid)!==String(tid))throw fail('请为当前帖子重新上传封面');}
async function canEdit(tid,uid){await readable(tid,uid);if(!uid||!await privileges.topics.canEdit(tid,uid))throw fail('只能编辑自己的帖子',403);}
module.exports.init=async({router,middleware})=>{
 await fs.mkdir(mediaRoot,{recursive:true});
 const guard=[middleware.authenticateRequest,middleware.redirectToHomeIfBanned,middleware.maintenanceMode,middleware.registrationComplete];
 const auth=[...guard,middleware.ensureLoggedIn,middleware.applyCSRF];
 const requireAdmin=(req,res,next)=>user.isAdministrator(req.uid).then(ok=>ok?next():res.status(403).json({error:'仅管理员可以访问运营后台'})).catch(next);
 require('./management').init({router,guard,auth,requireAdmin,wrap});
 require('./members').init({router,guard,auth,requireAdmin,wrap});
 await require('./banners').init({router,guard,auth,requireAdmin,wrap});
 const page=async(req,res,overrides={})=>{
  const view=overrides.view||(req.path.startsWith('/manage')?'manage':req.path.startsWith('/write')?'write':'feed');
  const isHome=view==='feed'&&!req.query.cid&&!req.query.q&&!req.query.sort&&(!req.query.page||req.query.page==='1');
  const [isAdmin,account,navigation,homepage]=await Promise.all([
   req.uid>0&&user.isAdministrator(req.uid),
   req.uid>0?user.getUserFields(req.uid,['username','userslug']):null,
   cms.visibleNavigation(),
   isHome?cms.homepage(render):null,
  ]);
  res.type('html').send(shell({uid:req.uid||0,user:account,isAdmin,csrf:generateToken(req),siteTitle:meta.config.title,siteLogo:meta.config['brand:logo'],view,section:view==='manage' && typeof req.query.section==='string' ? req.query.section : 'overview',path:req.path,navigation,homepage,...overrides}));
 };
 cms.init({router,guard,auth,requireAdmin,wrap,render,page});
 require('./activities').init({router,guard,auth,requireAdmin,wrap,render,page});
 require('./help-board').init({router,guard,auth,requireAdmin,render,page});
 require('./ai-review').init({router,guard,auth,requireAdmin,wrap,page});
 for(const route of ['/feed','/write','/write/:tid'])router.get(route,...guard,wrap((req,res)=>page(req,res)));
 router.get('/read/:tid',...guard,wrap(async(req,res)=>{
  const topic=await readable(req.params.tid,req.uid);
  res.redirect(302,`/topic/${topic.tid}`);
 }));
 router.get('/manage',...guard,middleware.ensureLoggedIn,requireAdmin,wrap(page));
 router.get('/api/maker/editor/categories',...guard,wrap(async(req,res)=>res.json(await categoryList(req.uid,req.query.write==='1'))));
 router.get('/api/maker/articles',...guard,wrap(async(req,res)=>{
  const ids=req.query.ids?String(req.query.ids).split(',').filter(id=>/^\d+$/.test(id)).slice(0,50):await db.getSortedSetRevRange('topics:tid',0,-1);
  const selected=req.query.cid?new Set([String(req.query.cid),...(await categories.getChildrenCids(req.query.cid)).map(String)]):null;
  const sort = req.query.sort;
  const query = text(req.query.q,100).toLowerCase();
  const candidates = [];
  // Batch storage reads and bound concurrent permission checks. The original
  // per-topic ACL also respects custom visibility hooks installed by plugins.
  const numericIds = ids.filter(id => /^\d+$/.test(String(id)));
  for (let offset=0; offset<numericIds.length; offset+=64) {
   const topicsData = await topics.getTopicsData(numericIds.slice(offset,offset+64));
   const eligible = topicsData.filter(t => t?.tid && !t.deleted && !t.scheduled &&
    (!selected || selected.has(String(t.cid))) && (sort !== 'unanswered' || t.postcount <= 1));
   const extras = await db.getObjects(eligible.map(t => 'maker:article:'+t.tid));
   for (let n=0; n<eligible.length; n+=8) {
    const group = await Promise.all(eligible.slice(n,n+8).map(async (topic,index) => {
     if (!await privileges.topics.canRead(topic.tid,req.uid)) return null;
     const extra = extras[n+index] || null;
     let preview;
     if (query) {
      const title = core('validator').unescape(topic.title);
      if (!extra?.summary && !title.toLowerCase().includes(query)) preview=await articleText(topic);
      if (!(title+' '+(extra?.summary || preview?.excerpt || '')).toLowerCase().includes(query)) return null;
     }
     return {topic,extra,preview:preview && {excerpt:preview.excerpt,readingMinutes:preview.readingMinutes}};
    }));
    candidates.push(...group.filter(Boolean));
   }
  }
  if (sort === 'popular') candidates.sort((a,b)=>b.topic.viewcount-a.topic.viewcount);
  else {
   const field = sort === 'newest' || sort === 'unanswered' ? 'timestamp' : 'lastposttime';
   candidates.sort((a,b)=>Number(b.topic.pinned)-Number(a.topic.pinned) ||
    Number(!!Number(b.extra?.featured))-Number(!!Number(a.extra?.featured)) ||
    (b.topic[field] || b.topic.timestamp)-(a.topic[field] || a.topic.timestamp));
  }
  const total=candidates.length,page=Math.max(1,parseInt(req.query.page)||1),pages=Math.ceil(total/12);
  const visible=req.query.ids ? candidates : candidates.slice((page-1)*12,page*12);
  const items=await Promise.all(visible.map(({topic,extra,preview})=>article(topic,req.uid,false,extra,preview)));
  res.json({items,total,page,pages:Math.ceil(total/12),siteTitle:meta.config.title,description:meta.config.description});
 }));
 router.get('/api/maker/articles/:tid',...guard,wrap(async(req,res)=>{const topic=await readable(req.params.tid,req.uid);if(req.query.view==='1')await topics.increaseViewCount(req,topic.tid);res.json(await article(topic,req.uid,true));}));
 router.post('/api/maker/editor/preview',...auth,wrap(async(req,res)=>res.json({html:await render(text(req.body.content,100000))})));
 router.post('/api/maker/editor/cover',...auth,upload.any(),wrap(async(req,res)=>{
  if(req.files?.length!==1||req.files[0].size>10*1024*1024)throw fail('请选择一张不超过 10 MB 的图片');
  const imageId=crypto.randomUUID();const target=path.join(mediaRoot,imageId+'.webp');
  try{const processor=sharp(req.files[0].path,{limitInputPixels:40000000});if(!['jpeg','png','webp'].includes((await processor.metadata()).format))throw Error('Unsupported image');await processor.rotate().resize(1800,1200,{fit:'inside',withoutEnlargement:true}).webp({quality:85}).toFile(target);await db.setObject(`maker:image:${imageId}`,{uid:req.uid,tid:0,timestamp:Date.now()});}catch(e){await fs.rm(target,{force:true});throw fail('图片无法处理，请选择 JPG、PNG 或 WebP 图片');}
  res.status(201).json({id:imageId,url:`/api/maker/editor/cover/${imageId}`});
 }));
 router.get('/api/maker/editor/cover/:id',...guard,wrap(async(req,res)=>{
  if(!/^[a-f0-9-]{36}$/.test(req.params.id))throw fail('图片不存在',404);
  const image=await db.getObject(`maker:image:${req.params.id}`);if(!image)throw fail('图片不存在',404);
  const privileged=req.uid>0&&(Number(image.uid)===req.uid||await user.isAdministrator(req.uid));
  if(!privileged){if(!image.tid)throw fail('图片不存在',404);await readable(image.tid,req.uid);if(await db.getObjectField(`maker:article:${image.tid}`,'coverId')!==req.params.id)throw fail('图片已移除',404);}
  res.set('Cache-Control','private, no-store').set('X-Content-Type-Options','nosniff').type('image/webp').sendFile(path.join(mediaRoot,req.params.id+'.webp'));
 }));
 const draftKey=async(req)=>{const key=req.params.key;if(!/^(new|\d+)$/.test(key))throw fail('草稿编号无效');if(key!=='new')await canEdit(key,req.uid);return `maker:draft:${req.uid}:${key}`;};
 router.get('/api/maker/editor/drafts/:key',...auth,wrap(async(req,res)=>res.json(await db.getObject(await draftKey(req))||{})));
 router.put('/api/maker/editor/drafts/:key',...auth,wrap(async(req,res)=>{const key=await draftKey(req);const data=validate(req.body);await coverAllowed(data.coverId,req.uid,req.params.key);await db.setObject(key,{...data,updated:Date.now()});res.json({saved:true,updated:Date.now()});}));
 router.delete('/api/maker/editor/drafts/:key',...auth,wrap(async(req,res)=>{await db.delete(await draftKey(req));res.json({ok:true});}));
 async function publish(req,res){
  if(await user.bans.isBanned(req.uid))throw fail('账号不能发布内容',403);
  const data=validate(req.body);const tid=req.params.tid;
  if(data.title.length<3||data.content.length<10)throw fail('标题至少 3 个字符，正文至少 10 个字符');
  const destination=await categories.getCategoryFields(data.cid,['cid','disabled','isSection']);if(!destination?.cid||destination.disabled||destination.isSection)throw fail('请选择启用中的可发帖板块');
  await coverAllowed(data.coverId,req.uid,tid);
  let topic;
  if(tid){await canEdit(tid,req.uid);topic=await topics.getTopicData(tid);if(Number(topic.cid)!==data.cid)throw fail('修改分区请在论坛主题工具中操作');await api.posts.edit(req,{pid:topic.mainPid,title:data.title,content:data.content});}
  else{if(!await privileges.categories.can('topics:create',data.cid,req.uid))throw fail('没有这个分区的发布权限',403);
   topic=await require('./ai-review').withArticle(data,()=>api.topics.create(req,{cid:String(data.cid),title:data.title,content:data.content,tags:[]}));
   if(topic.queued){
    await db.delete(`maker:draft:${req.uid}:new`);
    return res.status(202).json({queued:true,id:topic.id});
   }
   if(!topic.tid)throw fail('发布未完成，请查看审核队列');
  }
  await db.setObject(`maker:article:${topic.tid}`,{summary:data.summary,coverId:data.coverId,coverStyle:data.coverStyle,showCover:data.showCover,updated:Date.now()});
  if(data.coverId)await db.setObjectField(`maker:image:${data.coverId}`,'tid',topic.tid);
  await db.delete(`maker:draft:${req.uid}:${tid||'new'}`);
  res.status(tid?200:201).json({tid:topic.tid});
 }
 router.post('/api/maker/articles',...auth,wrap(publish));router.put('/api/maker/articles/:tid',...auth,wrap(publish));
 router.get('/api/maker/manage/overview',...guard,requireAdmin,wrap(async(req,res)=>{
  const global=await db.getObject('global');const ids=await db.getSortedSetRevRange('maker:resources',0,-1);const rows=(await db.getObjects(ids.map(id=>`maker:resource:${id}`))).filter(Boolean);
  const topicIds=await db.getSortedSetRevRange('topics:tid',0,-1);const activeTopics=(await topics.getTopicsFields(topicIds,['tid','deleted','scheduled'])).filter(t=>t.tid&&!t.deleted&&!t.scheduled);
  const activeIds=new Set(activeTopics.map(t=>String(t.tid)));const available=rows.filter(r=>!Number(r.hidden)&&r.tid&&activeIds.has(String(r.tid))).length;
  res.json({users:Number(global.userCount)||0,topics:activeTopics.length,posts:Number(global.postCount)||0,resources:available,hiddenResources:rows.length-available,resourcePending:(await require('./resource-service').stats()).pending,queued:await db.sortedSetCard('post:queue'),title:meta.config.title,description:meta.config.description,postQueue:!!meta.config.postQueue});
 }));
 router.get('/api/maker/manage/topics',...guard,requireAdmin,wrap(async(req,res)=>{
  const ids=await db.getSortedSetRevRange('topics:tid',0,-1);let rows=(await topics.getTopicsFields(ids,['tid','title','uid','cid','deleted','locked','pinned','timestamp','viewcount','postcount'])).filter(t=>t.tid);
  const q=text(req.query.q,100).toLowerCase();if(q)rows=rows.filter(t=>String(t.title).toLowerCase().includes(q));if(req.query.status==='deleted')rows=rows.filter(t=>t.deleted);else if(req.query.status!=='all')rows=rows.filter(t=>!t.deleted);
  const total=rows.length;const page=Math.max(1,parseInt(req.query.page)||1);rows=rows.slice((page-1)*20,page*20);
  for(const row of rows){row.featured=!!Number(await db.getObjectField(`maker:article:${row.tid}`,'featured'));row.title=core('validator').unescape(row.title);row.author=await user.getUserField(row.uid,'username');}
  res.json({items:rows,total,page,pages:Math.ceil(total/20)});
 }));
 router.post('/api/maker/manage/topics/:tid/:action',...auth,requireAdmin,wrap(async(req,res)=>{
  const {tid,action}=req.params;const topic=await topics.getTopicData(tid);if(!topic)throw fail('帖子不存在',404);
  if(action==='feature'||action==='unfeature'){await db.setObjectField(`maker:article:${tid}`,'featured',action==='feature'?1:0);}
  else if(['pin','unpin','lock','unlock','delete','restore'].includes(action)){await api.topics[action](req,{tids:[tid]});}
  else throw fail('不支持的管理操作');res.json({ok:true});
 }));
 router.put('/api/maker/manage/settings',...auth,requireAdmin,wrap(async(req,res)=>{
  const title=text(req.body.title,60),description=text(req.body.description,300);if(title.length<2)throw fail('社区名称至少 2 个字符');
  if(typeof req.body.postQueue!=='boolean')throw fail('审核设置无效');
  await meta.configs.setMultiple({title,description,browserTitle:title+' · 技术论坛与资源广场',postQueue:req.body.postQueue?1:0});res.json({ok:true});
 }));
};
