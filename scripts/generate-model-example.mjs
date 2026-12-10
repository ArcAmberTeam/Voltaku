import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import * as THREE from '../forum/node_modules/three/build/three.module.js';
import {STLExporter} from '../forum/node_modules/three/examples/jsm/exporters/STLExporter.js';
const root=path.resolve(import.meta.dirname,'..'),req=createRequire(path.join(root,'forum/package.json')),{zipSync,strToU8}=req('fflate');
for(const [version,slot] of [['1.0.0',4],['1.1.0',5]]){
 const dir=path.join(root,'runtime/model-example',version);fs.mkdirSync(dir,{recursive:true});
 const shape=new THREE.Shape();const points=[[0,0],[60,0],[60,14],[30+slot/2,14],[30+slot/2,5],[30-slot/2,5],[30-slot/2,14],[0,14]];points.forEach(([x,y],i)=>i?shape.lineTo(x,y):shape.moveTo(x,y));shape.closePath();
 const geo=new THREE.ExtrudeGeometry(shape,{depth:24,bevelEnabled:false,steps:1});geo.rotateX(Math.PI/2);geo.translate(0,24,0);const mesh=new THREE.Mesh(geo);mesh.updateMatrixWorld();
 const binary=new STLExporter().parse(mesh,{binary:true});fs.writeFileSync(path.join(dir,'card-stand.stl'),Buffer.from(binary.buffer));
 const a=geo.attributes.position,vertices=Array.from({length:a.count},(_,i)=>`<vertex x="${a.getX(i)}" y="${a.getY(i)}" z="${a.getZ(i)}"/>`).join(''),triangles=Array.from({length:a.count/3},(_,i)=>`<triangle v1="${i*3}" v2="${i*3+1}" v3="${i*3+2}"/>`).join('');
 const model=`<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="zh-CN" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">Card stand ${version}</metadata><resources><object id="1" type="model"><mesh><vertices>${vertices}</vertices><triangles>${triangles}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`;
 fs.writeFileSync(path.join(dir,'card-stand.3mf'),zipSync({'3D/3dmodel.model':strToU8(model),'[Content_Types].xml':strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),'_rels/.rels':strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" Target="/3D/3dmodel.model"/></Relationships>')}));
 fs.writeFileSync(path.join(dir,'README.txt'),`桌面卡片座 · 在线预览示例\n版本 ${version} / CC0-1.0\n尺寸 60 × 24 × 14 mm；槽宽 ${slot} mm，槽深 9 mm。\nSTL 与 3MF 包含同一几何体。3MF 不含机型或切片配置。\n这是用于体验模型预览和版本管理的示例，未进行实物打印验证。\n请在切片软件中检查尺寸、方向和打印参数。\n`);
 console.log(version+': '+a.count/3+' triangles');
}
