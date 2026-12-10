import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const base='http://localhost:4567';
const secrets=JSON.parse(fs.readFileSync(new URL('../../runtime/local-secrets.json',import.meta.url)));
let cookie='',csrf='';
async function call(url,options={},authenticated=true){const r=await fetch(base+url,{redirect:'manual',...options,headers:{...(authenticated?{cookie,'x-csrf-token':csrf}:{}),...options.headers}});if(authenticated&&r.headers.getSetCookie().length)cookie=r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');return r;}
let r=await call('/api/config');csrf=(await r.json()).csrf_token;
r=await call('/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:secrets.adminPassword})});assert.equal(r.status,200,await r.text());
r=await call('/api/config');csrf=(await r.json()).csrf_token;
async function publish(data,fileName,content){const body=new FormData();Object.entries({version:'1.0.0',license:'CC-BY-4.0',...data}).forEach(([k,v])=>body.set(k,v));body.set('files',new Blob([content]),fileName);const r=await call('/api/maker/resources',{method:'POST',body});const result=await r.json();assert.equal(r.status,201,JSON.stringify(result));return result;}
const examples=[
 {type:'model',title:'参数化桌面收纳盒（示例）',summary:'一份可修改尺寸的 OpenSCAD 入门模型，练习从参数到实体的设计流程。',tags:'示例,3D打印,OpenSCAD',description:'本站提供的入门示例，可下载、修改与分享。\n\n使用方法：在 OpenSCAD 中打开 maker-box.scad，修改 length、width、height 和 wall，按 F6 渲染后导出 STL。\n\n默认尺寸为 80 × 50 × 30 mm，壁厚 2 mm。请先检查切片结果，结合设备和材料调整打印参数。本文件不包含机型专用切片配置。',name:'maker-box.scad',content:'// CC-BY-4.0 | Maker Commons starter example\nlength=80; width=50; height=30; wall=2;\nassert(length>2*wall && width>2*wall && height>wall);\ndifference(){\n cube([length,width,height]);\n translate([wall,wall,wall]) cube([length-2*wall,width-2*wall,height]);\n}\n'},
 {type:'project',title:'开源硬件项目发布模板（示例）',summary:'整理材料清单、装配步骤、源码与测试记录，让其他玩家能够复现你的项目。',tags:'示例,开源硬件,项目模板',description:'这是一个用于发布开源创客项目的 Markdown 模板，并非已完成的硬件产品。\n\n下载后填写项目目标、材料清单、装配与接线步骤、固件编译方法、测试结果和已知问题。\n\n每次发布请注明版本与许可证，将模型、代码和文档打包，并在讨论帖中记录后续更新。',name:'PROJECT-TEMPLATE.md',content:'# 项目名称\n\n## 目标与适用范围\n说明项目用途和边界。\n\n## 版本与许可证\n版本：1.0.0\n许可证：请根据项目实际填写\n\n## 材料清单\n| 名称 | 型号 | 数量 | 备注 |\n|---|---|---|---|\n| 待填写 | 待填写 | 1 | |\n\n## 机械装配与接线\n标注图纸版本、电源规格和接口定义。\n\n## 源码与运行\n列出依赖版本、编译命令、烧录方法。\n\n## 验证记录\n记录环境、步骤、预期结果、实际结果。\n\n## 已知问题\n明确尚未验证的部分。\n\n## 来源与致谢\n为引用的作品标明作者和许可。\n'},
 {type:'code',title:'BOM 材料清单统计工具（示例）',summary:'用 Python 标准库读取 CSV，计算材料数量与总成本，无需安装额外依赖。',license:'MIT',tags:'示例,Python,BOM',description:'一个最小可用的材料清单统计脚本，使用 Python 3 标准库。\n\n准备 UTF-8 CSV 文件，表头为 name,quantity,unit_price。运行：python bom_total.py materials.csv\n\n数量与单价使用 Decimal 计算；空白行会跳过。示例输入：电阻,10,0.20。请使用相同货币单位。代码按 MIT 许可证提供。',name:'bom_total.py',content:'# SPDX-License-Identifier: MIT\n# Copyright (c) 2026 Maker Commons\nimport csv\nimport sys\nfrom decimal import Decimal\n\ndef total(filename):\n    amount = Decimal("0")\n    with open(filename, encoding="utf-8-sig", newline="") as source:\n        for row in csv.DictReader(source):\n            if not row.get("name", "").strip():\n                continue\n            subtotal = Decimal(row["quantity"]) * Decimal(row["unit_price"])\n            print(f"{row[\"name\"]}: {subtotal:.2f}")\n            amount += subtotal\n    print(f"Total: {amount:.2f}")\n    return amount\n\nif __name__ == "__main__":\n    if len(sys.argv) != 2:\n        raise SystemExit("Usage: python bom_total.py materials.csv")\n    total(sys.argv[1])\n'},
 {type:'document',title:'从想法到复现：创作记录清单（示例）',summary:'用一份简明的记录清单，保存设计依据、实验过程和可复现的结果。',tags:'示例,文档,复现',description:'一份可以直接复制使用的创作记录清单。\n\n它帮助你在论坛中记录从需求、方案、测试到复盘的过程，并与资源广场中的文件对应。\n\n建议每次实验记录日期、版本、环境和失败现象，不只保留最终成功的照片。',name:'REPRODUCIBILITY.md',content:'# 创作记录清单\n\n- [ ] 写清目标与约束\n- [ ] 记录软硬件版本\n- [ ] 提供材料清单和设计文件\n- [ ] 标出引用来源和许可证\n- [ ] 给出逐步操作说明\n- [ ] 写明验证条件和测量方法\n- [ ] 保留失败现象与排查过程\n- [ ] 说明已知局限\n- [ ] 为资源文件标注版本\n- [ ] 关联讨论帖，欢迎他人提交复现记录\n\n许可证：CC-BY-4.0；作者：创客公社示例资料。\n'}
];
const existing=await (await call('/api/maker/resources')).json();
for(const sample of examples){if(existing.items.some(x=>x.title===sample.title))continue;const {name,content,...data}=sample;await publish(data,name,content);}
console.log('PASS: admin login, four example resources published with real downloadable files.');
const payload={type:'code',title:'集成验证临时资源',description:'这是自动化验证上传下载和权限的临时资源，完成后会下架。',tags:'验证',license:'MIT'};
const sample='maker integration check: '+crypto.randomBytes(16).toString('hex');
const created=await publish(payload,'check.txt',sample);
const detail=await (await call(`/api/maker/resources/${created.id}`)).json();assert.equal(detail.tid,created.tid);
r=await call(`/api/maker/resources/${created.id}/files/${detail.files[0].id}`,{},false);assert.equal(await r.text(),sample);
console.log('PASS: uploaded bytes round-trip exactly; topic linked.');
r=await call(`/api/maker/resources/${created.id}/save`,{method:'POST'});assert.equal((await r.json()).saved,true);
const saved=await (await call('/api/maker/resources?saved=1')).json();assert(saved.items.some(x=>x.id===created.id));
r=await call(`/api/maker/resources/${created.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,version:'1.0.1',summary:'已验证编辑'})});assert.equal(r.status,200);
assert.equal((await (await call(`/api/maker/resources/${created.id}`)).json()).version,'1.0.1');
console.log('PASS: favorites and metadata edit persist.');
r=await call('/api/maker/resources',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'},false);assert(r.status>=300);
r=await call(`/api/maker/resources/${created.id}/save`,{method:'POST',headers:{'x-csrf-token':'invalid'}});assert.equal(r.status,403);
r=await call(`/api/maker/resources/${created.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,source:'javascript:alert(1)'})});assert.equal(r.status,400);
console.log('PASS: anonymous writes, invalid CSRF and unsafe source URLs rejected.');
r=await call(`/api/maker/resources/${created.id}`,{method:'DELETE'});assert.equal(r.status,200);
r=await call(`/api/maker/resources/${created.id}`,{},false);assert.equal(r.status,404);
r=await call(`/api/maker/resources/${created.id}/files/${detail.files[0].id}`,{},false);assert.equal(r.status,404);
console.log('PASS: withdrawn resource and files are inaccessible.');
const all=await (await call('/api/maker/resources',{},false)).json();assert.equal(all.total,4);
const filtered=await (await call('/api/maker/resources?type=model&q=OpenSCAD',{},false)).json();assert.equal(filtered.total,1);
console.log('PASS: category and text filtering; four public examples remain.');
const adminSession={cookie,csrf};
const qaName='qa_'+Date.now(); const qaPassword=crypto.randomBytes(20).toString('base64url');
r=await call('/api/v3/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:qaName,password:qaPassword})});
const account=await r.json();assert.equal(r.status,200,JSON.stringify(account));const qaUid=account.response.uid;
try {
 cookie='';csrf='';r=await call('/api/config');csrf=(await r.json()).csrf_token;
 r=await call('/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:qaName,password:qaPassword})});assert.equal(r.status,200);
 r=await call('/api/config');csrf=(await r.json()).csrf_token;
 await new Promise(resolve=>setTimeout(resolve,11000)); // Respect NodeBB's new-member cooldown.
 const target=all.items[0];
 r=await call(`/api/maker/resources/${target.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});assert.equal(r.status,403);
 r=await call(`/api/maker/resources/${target.id}`,{method:'DELETE'});assert.equal(r.status,403);
 const own=await publish({...payload,title:'普通成员发布权限验证'},'member.txt','ordinary member file');
 r=await call(`/api/maker/resources/${own.id}`,{method:'DELETE'});assert.equal(r.status,200);
 console.log('PASS: ordinary member can publish; cannot edit or withdraw another author resource.');
} finally {
 ({cookie,csrf}=adminSession);
 r=await call(`/api/v3/users/${qaUid}`,{method:'DELETE'});assert.equal(r.status,200,'Temporary account cleanup failed');
}
fs.writeFileSync(new URL('../../runtime/verification.json',import.meta.url),JSON.stringify({date:new Date().toISOString(),passed:true,checks:['login','publish','topic-link','file-roundtrip','favorite','edit','anonymous-write-denial','csrf','unsafe-url','withdrawn-file-denial','search','ordinary-member-publish','cross-author-edit-denial','cross-author-delete-denial'],resourceCount:all.total},null,2));
