'use strict';
const {Worker}=require('node:worker_threads');
const path=require('node:path');
let active=0;
module.exports=async(input,output,ext)=>{
 if(active>=2)throw Object.assign(Error('模型处理繁忙，请稍后重新上传'),{status:503});
 active++;
 try{return await new Promise((resolve,reject)=>{
  const worker=new Worker(path.join(__dirname,ext==='thumbnail'?'thumbnail-worker.cjs':'model-worker.cjs'),{workerData:{input,output,ext,packagePath:path.join(nodebb.require('nconf').get('base_dir'),'package.json')},resourceLimits:{maxOldGenerationSizeMb:384}});
  const timer=setTimeout(()=>{worker.terminate();reject(Error('模型解析超过 20 秒，请简化模型后重试'));},20000);
  worker.once('message',data=>{clearTimeout(timer);worker.terminate();data.ok?resolve(data):reject(Error(data.error));});
  worker.once('error',err=>{clearTimeout(timer);reject(Error('模型解析失败：'+err.message));});
  worker.once('exit',code=>{clearTimeout(timer);if(code!==0)reject(Error('模型解析任务已停止'));});
 });}finally{active--;}
};
