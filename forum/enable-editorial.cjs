'use strict';
require('./require-main');require('./nodebb-global');
const path=require('node:path');const nconf=require('nconf');nconf.argv().env({separator:'__'});require('./src/prestart').loadConfig(path.join(__dirname,'config.json'));require('./src/prestart').setupWinston();
(async()=>{const db=require('./src/database');await db.init();const meta=require('./src/meta');await meta.configs.init();await meta.configs.setMultiple({homePageRoute:'custom',homePageCustom:'feed'});
 const nav=require('./src/navigation/admin');let items=await nav.get();items=items.filter(x=>!['/feed','/write','/manage'].includes(x.route));
 items.unshift({route:'/feed',title:'图文首页',text:'图文首页',iconClass:'fa-newspaper',textClass:'',enabled:true,groups:[]});
 const adminIndex=items.findIndex(x=>x.route==='/admin');items.splice(adminIndex<0?items.length:adminIndex,0,{route:'/write',title:'图文创作',text:'图文创作',iconClass:'fa-pen',textClass:'',enabled:true,groups:['registered-users']},{route:'/manage',title:'运营后台',text:'运营后台',iconClass:'fa-gauge',textClass:'',enabled:true,groups:['administrators']});await nav.save(items);
 console.log('Editorial homepage and management navigation enabled.');await db.close();process.exit(0);})().catch(e=>{console.error(e);process.exit(1);});
