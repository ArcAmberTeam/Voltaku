'use strict';
const path=require('node:path');
const root=path.resolve(__dirname,'..');
require(path.join(root,'forum/node_modules/esbuild')).buildSync({entryPoints:[path.join(root,'plugins/nodebb-plugin-maker-resources/viewer.mjs')],outfile:path.join(root,'plugins/nodebb-plugin-maker-resources/public/viewer.bundle.js'),nodePaths:[path.join(root,'forum/node_modules')],bundle:true,minify:true,format:'esm',target:['es2022'],legalComments:'eof'});
console.log('Built local Three.js model viewer');
