const {test}=require('node:test'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const {findBrowser}=require('./browser-discovery');
test('discovers Linux PATH Chromium',()=>assert.equal(findBrowser({platform:'linux',env:{PATH:'/opt/test:/usr/bin'},exists:p=>p==='/opt/test/chromium'}),'/opt/test/chromium'));
test('discovers macOS Chrome',()=>assert.match(findBrowser({platform:'darwin',env:{},exists:p=>p.startsWith('/Applications/Google Chrome.app')}),/Google Chrome$/));
test('discovers Windows Edge with spaces',()=>assert.equal(findBrowser({platform:'win32',env:{PROGRAMFILES:'D:\\Apps'},exists:p=>p==='D:\\Apps\\Microsoft\\Edge\\Application\\msedge.exe'}),'D:\\Apps\\Microsoft\\Edge\\Application\\msedge.exe'));
test('missing explicit override cannot silently fall back',()=>assert.equal(findBrowser({env:{CIV_BROWSER_PATH:'/missing',PATH:'/usr/bin'},exists:p=>p==='/usr/bin/chromium'}),null));
for(const script of ['two-client-test.js','five-client-test.js','browser-smoke.js','focus-layout-test.js','astronomy-browser-test.js','indonesia-browser-test.js','dice-browser-test.js','ibrahim-browser-test.js','actor-colour-browser-test.js','oxford-browser-test.js'])
 test(script+' fails if its required browser is unavailable',()=>{
   const r=spawnSync(process.execPath,[require('node:path').join(__dirname,script)],{encoding:'utf8',env:{...process.env,CIV_BROWSER_PATH:'/definitely-missing-civ-browser'},timeout:10000});
   assert.notEqual(r.status,0);assert.match(r.stdout+r.stderr,/Required browser unavailable/);
 });
test('aggregate verification refuses a skipped soak',()=>{
 const r=spawnSync(process.execPath,[require('node:path').join(__dirname,'check-all.js')],{encoding:'utf8',env:{...process.env,CIV_SKIP_SOAK:'1'},timeout:10000});
 assert.notEqual(r.status,0);assert.match(r.stdout+r.stderr,/refuses skipped soak/);
});
