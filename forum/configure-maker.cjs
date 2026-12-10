'use strict';
require('./require-main');
require('./nodebb-global');
const path=require('node:path');
const nconf=require('nconf');
nconf.argv().env({separator:'__'});
require('./src/prestart').loadConfig(path.join(__dirname,'config.json'));
require('./src/prestart').setupWinston();
const db=require('./src/database');
const meta=require('./src/meta');
(async()=>{
 await db.init();await meta.configs.init();
 await meta.configs.setMultiple({title:'创客公社',browserTitle:'创客公社 · 技术论坛与资源广场',description:'围绕电子、机械、机器人与开源创造展开深入讨论，分享模型、项目、代码和文档。', 'defaultLang':'zh-CN', 'homePageRoute':'categories','allowGuestSearching':1,'registrationType':'normal','requireEmailConfirmation':0,'maximumFileSize':102400,'minimumPostLength':10,'minimumTitleLength':3,'postDelay':10,'email:sendWelcome':0,'activitypubEnabled':0});
 await meta.configs.setMultiple({postQueue:0});
 const plugins=require('./src/plugins');await plugins.toggleActive('nodebb-plugin-maker-resources',true);await plugins.toggleActive('nodebb-plugin-web-push',false);await plugins.init();
 const categories=require('./src/categories');
 if(!await db.getObjectField('maker:settings','configured')){
  const initial=[['社区公告与使用指南','社区动态、发布规范，以及新成员的第一站。','fa-bullhorn','#477757'],['电子与嵌入式','从电路设计、单片机到传感器，交流实践与调试经验。','fa-microchip','#4f8080'],['机械与 3D 打印','机械结构、建模切片、材料选择与制作工艺。','fa-cube','#9a8b5a'],['机器人与自动化','机械臂、移动机器人、控制算法与系统集成。','fa-gears','#627ca0']];
  for(let i=0;i<initial.length;i++){const [name,description,icon,bgColor]=initial[i];await categories.update({[i+1]:{name,description,icon,bgColor,order:i+1}});}
  const sw=await categories.create({name:'软件与开源开发',description:'代码交流、工具分享与开源项目协作。',icon:'fa-code',bgColor:'#7b7398',order:5});
  const resources=await categories.create({name:'资源发布与讨论',description:'模型、开源项目、代码与文档的配套讨论。前往资源广场发布和下载。',icon:'fa-folder-open',bgColor:'#66874e',order:6});
  await categories.create({name:'创作记录与交流',description:'记录探索过程、展示作品、寻找一起动手的伙伴。',icon:'fa-flask',bgColor:'#ab805f',order:7});
  await db.setObject('maker:settings',{resourceCid:resources.cid,softwareCid:sw.cid,configured:1});
  await require('./src/posts').edit({pid:1,uid:1,title:'欢迎来到创客公社｜从技术讨论到共同创造',content:'这里是以技术讨论为核心的创客社区。\n\n## 技术论坛\n按电子与嵌入式、机械与 3D 打印、机器人与自动化、软件与开源开发等分区交流。欢迎分享实验记录、提出具体问题和展示复现成果。\n\n## 资源广场\n[进入资源广场](/resources)，分享模型、开源项目、代码工具与文档教程。资源发布后会自动建立配套讨论帖，文件和讨论使用同一个论坛账号。\n\n## 发布建议\n说明用途、环境、版本、许可证和验证步骤；引用其他作品时标明来源。资源广场内标有「示例」的内容是本站搭建时提供的入门材料，可由管理员下架。\n\n社区名称和版块都可以在管理后台调整。'});
 }
 const navigation=[{route:'/categories',text:'技术论坛',title:'技术论坛',iconClass:'fa-comments'}, {route:'/resources',text:'资源广场',title:'资源广场',iconClass:'fa-cubes'}, {route:'/recent',text:'最新讨论',title:'最新讨论',iconClass:'fa-clock'}, {route:'/tags',text:'主题标签',title:'主题标签',iconClass:'fa-tags'}, {route:'/users',text:'社区成员',title:'社区成员',iconClass:'fa-users'}, {route:'/admin',text:'管理后台',title:'管理后台',iconClass:'fa-cog',groups:['administrators']}].map(v=>({...v,enabled:true,textClass:''}));
 await require('./src/navigation/admin').save(navigation);
 await require('./src/user').setUserField(1,'email:confirmed',1);
 await db.setObjectField('user:1:settings','userLang','zh-CN');
 const topics=require('./src/topics'); if(Number(await topics.getTopicField(1,'cid'))!==1) await topics.tools.move(1,{cid:1,uid:1});
 const labels=[['社区公告与使用指南','社区动态、发布规范，以及新成员的第一站。','fa-bullhorn','#477757'],['电子与嵌入式','电路设计、单片机、传感器与调试经验。','fa-microchip','#4f8080'],['机械与 3D 打印','机械结构、建模切片、材料与工艺。','fa-cube','#9a8b5a'],['机器人与自动化','机械臂、移动机器人、控制算法与系统集成。','fa-gears','#627ca0']];
 for(let i=0;i<labels.length;i++){const [name,description,icon,bgColor]=labels[i];await categories.update({[i+1]:{name,description,icon,bgColor,order:i+1}});}
 console.log('Chinese community, categories and resource plugin configured.');
 await db.close();process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
