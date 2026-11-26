"use strict";
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');

// One discovery policy for every required CDP test. An explicit override is
// strict: a typo must not silently run a different browser or skip the suite.
function findBrowser({env=process.env,platform=process.platform,exists=fs.existsSync,home=os.homedir()}={}) {
  const override=env.CIV_BROWSER_PATH || env.CHROME_PATH;
  if(override)return exists(override)?override:null;
  const windows=platform==='win32',p=windows?path.win32:path.posix;
  const names=windows?['chrome.exe','msedge.exe','chromium.exe']:['google-chrome','google-chrome-stable','chromium','chromium-browser','microsoft-edge'];
  const candidates=(env.PATH || env.Path || '').split(windows?';':':').filter(Boolean).flatMap(dir=>names.map(n=>p.join(dir,n)));
  if(windows)for(const root of [env.PROGRAMFILES,env['PROGRAMFILES(X86)'],env.LOCALAPPDATA,'C:/Program Files','C:/Program Files (x86)'].filter(Boolean)) {
    candidates.push(p.join(root,'Google/Chrome/Application/chrome.exe'),p.join(root,'Microsoft/Edge/Application/msedge.exe'));
  }
  else candidates.push('/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser','/opt/google/chrome/chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  const installed=candidates.find(exists);if(installed)return installed;
  // Also recognize an already installed Playwright Chromium. No download or
  // dependency installation happens as part of discovery.
  const cache=env.PLAYWRIGHT_BROWSERS_PATH || (windows?p.join(env.LOCALAPPDATA || p.join(home,'AppData/Local'),'ms-playwright'):
    p.join(home,platform==='darwin'?'Library/Caches/ms-playwright':'.cache/ms-playwright'));
  try {for(const dir of fs.readdirSync(cache).filter(d=>/^chromium-/.test(d)).sort().reverse()){
    for(const suffix of ['chrome-linux/chrome','chrome-linux64/chrome','chrome-win/chrome.exe','chrome-win64/chrome.exe','chrome-mac/Chromium.app/Contents/MacOS/Chromium']){
      const file=p.join(cache,dir,suffix);if(exists(file))return file;
    }
  }}catch{ /* cache is optional */ }
  return null;
}
function requireBrowser(){const browser=findBrowser();if(!browser)throw new Error('Required browser unavailable. Install Chrome/Chromium/Edge or set CIV_BROWSER_PATH to its executable. No browser tests ran.');return browser;}
module.exports={findBrowser,requireBrowser};
