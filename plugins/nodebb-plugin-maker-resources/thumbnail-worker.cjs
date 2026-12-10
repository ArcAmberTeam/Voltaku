'use strict';
// Rasterize validated geometry locally. No browser, external images, or executable model content.
const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const sharp = createRequire(workerData.packagePath)('sharp');
const W = 960, H = 720;
async function render(viewIndex=0) {
 const input = await fs.readFile(workerData.input);
 const count = input.length >= 84 ? input.readUInt32LE(80) : 0;
 if (!count || count > 500000 || input.length !== 84 + count * 50) throw Error('模型封面输入无效');
 const vertices = new Float32Array(count * 9);
 const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
 // Z is up. The camera looks down from the positive X / negative Y side.
 const angle=[45,20,70][viewIndex]*Math.PI/180,pitch=[30,45,20][viewIndex]*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),cp=Math.cos(pitch),sp=Math.sin(pitch);
 const right = [c,s,0], up = [-s*sp,c*sp,cp], view = [s*cp,-c*cp,sp];
 for (let i = 0; i < count * 3; i++) {
  const at = 84 + Math.floor(i / 3) * 50 + 12 + (i % 3) * 12;
  const p = [input.readFloatLE(at), input.readFloatLE(at + 4), input.readFloatLE(at + 8)];
  if (p.some(n => !Number.isFinite(n) || Math.abs(n) > 1e8)) throw Error('模型封面坐标无效');
  for (let a = 0; a < 3; a++) { const basis = [right, up, view][a]; const v = p[0]*basis[0]+p[1]*basis[1]+p[2]*basis[2]; vertices[i*3+a] = v; min[a] = Math.min(min[a],v); max[a] = Math.max(max[a],v); }
 }
 const extentX = max[0]-min[0], extentY = max[1]-min[1];
 const scale = Math.min(W*.76/Math.max(extentX,.00001), H*.68/Math.max(extentY,.00001));
 const cx = (min[0]+max[0])/2, cy = (min[1]+max[1])/2;
 for (let i=0;i<vertices.length;i+=3) { vertices[i]=(vertices[i]-cx)*scale+W/2; vertices[i+1]=H*.47-(vertices[i+1]-cy)*scale; }
 const pixels = Buffer.alloc(W*H*3), depth = new Float32Array(W*H).fill(-Infinity);
 const shadowY = Math.min(H*.86,H*.47+extentY*scale/2+18), shadowW=Math.max(60,extentX*scale*.5);
 for(let y=0;y<H;y++) for(let x=0;x<W;x++) {
  const shade = 18*Math.exp(-(((x-W/2)/shadowW)**2+((y-shadowY)/29)**2)*2.1);
  const gradient = 4*(1-y/H), pos=(y*W+x)*3;
  pixels[pos]=Math.round(243+gradient-shade); pixels[pos+1]=Math.round(242+gradient-shade); pixels[pos+2]=Math.round(237+gradient-shade);
 }
 let filled=0;
 for(let i=0;i<count;i++) {
  const at=i*9, x0=vertices[at],y0=vertices[at+1],z0=vertices[at+2],x1=vertices[at+3],y1=vertices[at+4],z1=vertices[at+5],x2=vertices[at+6],y2=vertices[at+7],z2=vertices[at+8];
  const area=(x1-x0)*(y2-y0)-(y1-y0)*(x2-x0); if(Math.abs(area)<1e-9)continue;
  const loX=Math.max(0,Math.floor(Math.min(x0,x1,x2))),hiX=Math.min(W-1,Math.ceil(Math.max(x0,x1,x2))),loY=Math.max(0,Math.floor(Math.min(y0,y1,y2))),hiY=Math.min(H-1,Math.ceil(Math.max(y0,y1,y2)));
  // Face normal in camera space, with two-sided lighting for open surface models.
  let nx=((y1-y0)*(z2-z0)-(z1-z0)*(y2-y0))/scale,ny=((z1-z0)*(x2-x0)-(x1-x0)*(z2-z0))/scale,nz=area/(scale*scale);
  const length=Math.hypot(nx,ny,nz); if(!length)continue; if(nz<0){nx=-nx;ny=-ny;nz=-nz;}
  const light=.53+.47*Math.max(0,(-nx*.35-ny*.55+nz*.76)/length);
  const rgb=[211,180,111].map(n=>Math.round(n*light));
  const da=(y2-y0)/area, db=-(y1-y0)/area;
  for(let y=loY;y<=hiY;y++) {
   let a=((loX+.5-x0)*(y2-y0)-(y+.5-y0)*(x2-x0))/area;
   let b=((x1-x0)*(y+.5-y0)-(y1-y0)*(loX+.5-x0))/area;
   for(let x=loX;x<=hiX;x++,a+=da,b+=db) {
    if(a< -1e-6||b< -1e-6||a+b>1.000001)continue;
    const z=z0+a*(z1-z0)+b*(z2-z0),p=y*W+x;if(z<=depth[p])continue;
    if(depth[p]===-Infinity)filled++; depth[p]=z;pixels[p*3]=rgb[0];pixels[p*3+1]=rgb[1];pixels[p*3+2]=rgb[2];
   }
  }
 }
 if(!filled){if(viewIndex<2)return render(viewIndex+1);throw Error('模型没有可生成封面的有效表面');}
 await sharp(pixels,{raw:{width:W,height:H,channels:3}}).resize(800,600).webp({quality:87}).toFile(workerData.output);
 return {width:800,height:600};
}
render().then(result=>parentPort.postMessage({ok:true,...result})).catch(error=>parentPort.postMessage({ok:false,error:error.message}));
