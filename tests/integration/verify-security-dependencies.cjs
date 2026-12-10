'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { finished } = require('node:stream/promises');
const req = createRequire(path.resolve(__dirname, '../../forum/package.json'));
const archiveReq = createRequire(req.resolve('archiver'));
const readdirReq = createRequire(archiveReq.resolve('readdir-glob'));
const prettyReq = createRequire(req.resolve('pretty'));
const beautifyReq = createRequire(prettyReq.resolve('js-beautify'));
const editorReq = createRequire(beautifyReq.resolve('editorconfig'));
const glob = beautifyReq('glob');
const { ZipArchive } = req('archiver');
const { unzipSync, strFromU8 } = req('fflate');
const { rimraf } = req('rimraf');
const checks = [];
const fixtureParent = path.resolve(__dirname, '../../runtime/security-fixtures');
fs.mkdirSync(fixtureParent, { recursive:true });
const fixture = fs.mkdtempSync(path.join(fixtureParent, 'compat-'));
function inside(target) {
 const resolved = fs.realpathSync(target);
 const relative = path.relative(fs.realpathSync(fixtureParent), resolved);
 assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative), 'cleanup must stay inside fixtures');
 return resolved;
}
async function zip(append) {
 const archive = new ZipArchive({zlib:{level:9}}), chunks=[];
 archive.on('data',chunk=>chunks.push(chunk));
 const completion = finished(archive);
 append(archive); await archive.finalize(); await completion;
 return unzipSync(Buffer.concat(chunks));
}
(async()=>{
 try {
  const source = path.join(fixture,'source');
  fs.mkdirSync(path.join(source,'子目录'),{recursive:true});
  fs.writeFileSync(path.join(source,'readme.txt'),'资源导出测试\n');
  fs.writeFileSync(path.join(source,'子目录','model.bin'),Buffer.from([0,1,255,8]));
  fs.writeFileSync(path.join(source,'skip.tmp'),'excluded');
  const files = await zip(archive=>archive.directory(source,'profile'));
  assert.equal(strFromU8(files['profile/readme.txt']),'资源导出测试\n');
  assert.deepEqual(Buffer.from(files['profile/子目录/model.bin']),Buffer.from([0,1,255,8]));
  const filtered = await zip(archive=>archive.glob('**/*',{cwd:source,ignore:['**/*.tmp'],dot:true}));
  assert(filtered['readme.txt'] && filtered['子目录/model.bin']);
  assert(!filtered['skip.tmp']);
  checks.push('Archiver 8 ZipArchive directory and glob export: UTF-8 names and binary bytes preserved');
  for(const minimatch of [readdirReq('minimatch'),editorReq('minimatch')]) {
   assert(minimatch.minimatch('project/src/example.js','**/*.{js,ts}'));
   assert(!minimatch.minimatch('project/src/example.tmp','**/*.{js,ts}'));
   assert(new minimatch.Minimatch('**/模型.*').match('docs/模型.stl'));
  }
  checks.push('Scoped minimatch upgrades preserve brace, nested-path and Unicode matching');
  assert.deepEqual(glob.globSync('**/*.{txt,bin}',{cwd:source}).map(name=>name.split(path.sep).join('/')).sort(),['readme.txt','子目录/model.bin']);
  const controller = new AbortController(); let reads=0;
  const instrumentedFs={...fs,readdir(...args){reads++;controller.abort();return fs.readdir(...args);}};
  await assert.rejects(glob.glob('**/*',{cwd:source,signal:controller.signal,fs:instrumentedFs}),e=>e.name==='AbortError');
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(reads,1,'aborted traversal must not descend into more directories');
  checks.push('Glob matching works; abort after first directory read stops traversal');
  fs.writeFileSync(path.join(fixture,'.editorconfig'),'root = true\n\n[*.{js,ts}]\nindent_style = space\nindent_size = 4\n');
  const input=path.join(fixture,'sample.js');fs.writeFileSync(input,'if(true){hello();}');
  const settings=beautifyReq('editorconfig').parseSync(input);
  assert.equal(settings.indent_size,4);
  const formatted=prettyReq('js-beautify').js(fs.readFileSync(input,'utf8'),settings);
  assert.match(formatted,/\n {4}hello\(\);/);
  assert.match(req('pretty')('<div><p>技术论坛</p><code>a &lt; b</code></div>'),/技术论坛/);
  assert.match(req('pretty')('<div><code>a &lt; b</code></div>'),/a &lt; b/);
  checks.push('EditorConfig and existing HTML/JavaScript formatters remain compatible');
  const erase=path.join(fixture,'erase-me');fs.mkdirSync(erase);fs.writeFileSync(path.join(erase,'test.txt'),'test');
  await rimraf(inside(erase));assert(!fs.existsSync(erase));assert(fs.existsSync(source));
  checks.push('Rimraf removes only the temporary target directory');
  const lock=req('./package-lock.json'),semver=req('semver');
  for(const [name,data] of Object.entries(lock.packages)) {
   if(name.endsWith('/glob'))assert(!semver.satisfies(data.version,'>=9.0.0 <=14.0.1'),name);
   if(name.endsWith('/minimatch'))assert(!semver.satisfies(data.version,'>=7.0.0 <11.0.1 || <3.1.4'),name);
   if(name.endsWith('/js-yaml'))assert(!semver.satisfies(data.version,'>=4.0.0 <4.3.2'),name);
  }
  checks.push('Lockfile contains no versions in the remediated advisory ranges');
  fs.writeFileSync(path.join(__dirname, '../../runtime/security-dependency-verification.json'),JSON.stringify({passed:true,timestamp:new Date().toISOString(),checks},null,2));
  console.log(checks.map(x=>'PASS '+x).join('\n'));
 } finally { fs.rmSync(inside(fixture),{recursive:true,force:true}); }
})().catch(error=>{console.error(error);process.exitCode=1;});
