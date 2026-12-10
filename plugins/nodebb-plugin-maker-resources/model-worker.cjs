'use strict';
const {parentPort,workerData}=require('node:worker_threads');
const fs=require('node:fs');
const path=require('node:path');
const {createRequire}=require('node:module');
const req=createRequire(workerData.packagePath);
const {unzipSync}=req('fflate');
const {DOMParser}=req('@xmldom/xmldom');
const MAX_FACES=500000;
const invalid=message=>{throw Error(message);};
const finite=n=>{n=Number(n);if(!Number.isFinite(n)||Math.abs(n)>1e8)invalid('模型坐标超出可预览范围');return n;};
const positions=[];
function triangle(points){if(positions.length/9>=MAX_FACES)invalid('模型超过 50 万三角面，请简化后上传，或用 ZIP 提供原始大模型');for(const point of points)for(const n of point)positions.push(finite(n));}
function stl(buffer){
 if(buffer.length>=84&&84+buffer.readUInt32LE(80)*50===buffer.length){
  const count=buffer.readUInt32LE(80);if(!count||count>MAX_FACES)invalid('STL 三角面数量无效或超过 50 万');
  for(let i=0;i<count;i++){const off=84+i*50+12;triangle(Array.from({length:3},(_,v)=>Array.from({length:3},(_,axis)=>buffer.readFloatLE(off+v*12+axis*4))));}
 }else{
  if(buffer.length>32*1024*1024)invalid('ASCII STL 超过 32 MB，请导出为二进制 STL');
  const text=buffer.toString('utf8');if(!/^\s*solid\b/i.test(text)||! /endsolid\b/i.test(text))invalid('不是有效的 STL 文件');
  const faces=[...text.matchAll(/facet\s+normal\s+[^\r\n]+\s+outer\s+loop([\s\S]*?)endloop\s+endfacet/gi)];
  if(!faces.length||faces.length>MAX_FACES)invalid('STL 没有有效三角面或超过预览上限');
  for(const face of faces){const vertices=[...face[1].matchAll(/vertex\s+([+\-\d.eE]+)\s+([+\-\d.eE]+)\s+([+\-\d.eE]+)/gi)];if(vertices.length!==3)invalid('STL 三角面顶点不完整');triangle(vertices.map(v=>v.slice(1).map(finite)));}
 }
}
function xml(bytes){
 if(bytes.length>20*1024*1024)invalid('3MF 单个模型 XML 超过 20 MB');
 const text=Buffer.from(bytes).toString('utf8');if(/<!\s*(DOCTYPE|ENTITY)/i.test(text))invalid('3MF 不允许包含 XML 外部实体或 DTD');
 let bad=false;const doc=new DOMParser({onError:()=>{bad=true;}}).parseFromString(text,'application/xml');
 if(bad||!doc.documentElement)invalid('3MF XML 格式损坏');return doc;
}
const children=(node,name)=>Array.from(node?.childNodes||[]).filter(x=>x.nodeType===1&&x.localName===name);
const child=(node,name)=>children(node,name)[0];
const integer=value=>{if(!/^\d+$/.test(value))invalid('3MF 索引无效');const n=Number(value);if(!Number.isSafeInteger(n))invalid('3MF 索引超出范围');return n;};
function transform(text,scale){if(!text)return p=>p;const m=text.trim().split(/\s+/).map(finite);if(m.length!==12)invalid('3MF 变换矩阵无效');return p=>[p[0]*m[0]+p[1]*m[3]+p[2]*m[6]+m[9]*scale,p[0]*m[1]+p[1]*m[4]+p[2]*m[7]+m[10]*scale,p[0]*m[2]+p[1]*m[5]+p[2]*m[8]+m[11]*scale];}
function mf(buffer){
 let total=0,count=0;const names=new Set();
 const archive=unzipSync(buffer,{filter:f=>{
  if(++count>2048||f.originalSize>64*1024*1024||(total+=f.originalSize)>128*1024*1024)invalid('3MF 解压规模超过安全上限');
  if(!Number.isSafeInteger(f.originalSize)||f.originalSize<0||f.name.includes('\\')||f.name.startsWith('/')||f.name.split('/').includes('..')||/[\x00-\x1f]/.test(f.name)||names.has(f.name))invalid('3MF 包含无效或重复路径');
  names.add(f.name);return /\.model$/i.test(f.name)||f.name==='_rels/.rels';
 }});
 const models=new Map();
 for(const [name,bytes] of Object.entries(archive))if(/\.model$/i.test(name)){
  const doc=xml(bytes),model=doc.documentElement;if(model.localName!=='model')invalid('3MF 模型根节点无效');
  const scale={micron:.001,millimeter:1,centimeter:10,inch:25.4,foot:304.8,meter:1000}[model.getAttribute('unit')||'millimeter'];if(!scale)invalid('不支持此 3MF 长度单位');
  const objects=new Map();for(const object of children(child(model,'resources'),'object')){const id=integer(object.getAttribute('id'));if(objects.has(id)||objects.size>=2000)invalid('3MF 对象重复或数量过多');objects.set(id,object);}
  models.set(name,{model,scale,objects});
 }
 if(!models.size)invalid('3MF 中没有模型数据');
 let root='3D/3dmodel.model';
 if(archive['_rels/.rels']){const rel=Array.from(xml(archive['_rels/.rels']).getElementsByTagName('*')).find(n=>n.localName==='Relationship'&&/\/3dmodel$/.test(n.getAttribute('Type')));if(rel){if(rel.getAttribute('TargetMode')==='External')invalid('3MF 不支持外部模型引用');root=resolvePart('',rel.getAttribute('Target'));}}
 if(!models.has(root)){if(models.size===1)root=models.keys().next().value;else invalid('3MF 主模型不存在');}
 let instances=0;
 function visit(file,id,chain,seen){
  const key=file+'#'+id;if(seen.has(key)||seen.size>32||++instances>5000)invalid('3MF 存在循环引用或对象层级过深');
  const entry=models.get(file),object=entry?.objects.get(id);if(!object)invalid('3MF 引用的对象不存在');
  const next=new Set(seen).add(key),mesh=child(object,'mesh');
  if(mesh){const vertices=children(child(mesh,'vertices'),'vertex');if(vertices.length>1500000)invalid('3MF 顶点过多');const points=vertices.map(v=>['x','y','z'].map(a=>{const n=v.getAttribute(a);if(n===null||n==='')invalid('3MF 缺少顶点坐标');return finite(n)*entry.scale;}));
   for(const t of children(child(mesh,'triangles'),'triangle')){const p=['v1','v2','v3'].map(a=>{const index=integer(t.getAttribute(a));if(index>=points.length)invalid('3MF 三角面索引越界');return chain.reduce((v,fn)=>fn(v),points[index]);});triangle(p);}
  }else{const components=children(child(object,'components'),'component');if(!components.length)invalid('3MF 对象没有网格或组件');for(const c of components){const attr=Array.from(c.attributes).find(a=>a.localName==='path');const target=attr?resolvePart(file,attr.value):file;visit(target,integer(c.getAttribute('objectid')),[transform(c.getAttribute('transform'),entry.scale),...chain],next);}}
 }
 const entry=models.get(root);for(const item of children(child(entry.model,'build'),'item')){if(['0','false'].includes(item.getAttribute('printable')))continue;const attr=Array.from(item.attributes).find(a=>a.localName==='path');visit(attr?resolvePart(root,attr.value):root,integer(item.getAttribute('objectid')),[transform(item.getAttribute('transform'),entry.scale)],new Set());}
 if(!positions.length)invalid('3MF 构建列表中没有可预览网格');
}
function resolvePart(from,target){if(!target||/[\\\x00-\x20]/.test(target)||/^[a-z]+:/i.test(target))invalid('3MF 仅支持包内模型引用');const resolved=path.posix.normalize(target.startsWith('/')?target.slice(1):path.posix.join(path.posix.dirname(from),target));if(resolved.startsWith('../')||resolved==='..')invalid('3MF 引用越界');return resolved;}
try{
 const buffer=fs.readFileSync(workerData.input);workerData.ext==='.stl'?stl(buffer):mf(buffer);
 const faces=positions.length/9,out=Buffer.alloc(84+faces*50),min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];out.write('Maker Commons preview / geometry only');out.writeUInt32LE(faces,80);
 for(let i=0;i<positions.length;i++){const axis=i%3,value=positions[i];min[axis]=Math.min(min[axis],value);max[axis]=Math.max(max[axis],value);out.writeFloatLE(value,84+Math.floor(i/9)*50+12+(i%9)*4);}
 if(!faces)invalid('模型为空');fs.writeFileSync(workerData.output,out);
 parentPort.postMessage({ok:true,faces,bounds:max.map((n,i)=>Number((n-min[i]).toFixed(3))),unit:workerData.ext==='.stl'?'STL 无单位，按 mm 展示':'mm',note:workerData.ext==='.3mf'?'几何预览，不包含材质、贴图、支撑或切片参数':''});
}catch(error){parentPort.postMessage({ok:false,error:error.message});}
