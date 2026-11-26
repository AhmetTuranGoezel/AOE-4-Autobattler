"use strict";
const {reporter,waitUntil,sleep}=require('./browser-harness');
const {room,click}=require('./playtest-browser-helpers');
const {install,converge}=require('./runtime-test-helpers');
const R=reporter();
(async()=>{let table;try{
 table=await room(3);const [oldHost,newHost,observer]=table.tabs;
 // Rare recovery fixture. This is not a game played from setup to victory.
 await install(table);
 const before=await oldHost.eval('(async()=>({revision:UI.debugState().revision,map:UI.debugState().map,players:UI.debugState().players,credentials:await CivSessionStore.loadCredentials(Net.getCredentials().gameId)}))()');
 const url=await oldHost.eval('location.href');
 // Invalid credentials by themselves must not demote a host or borrow a seat.
 await oldHost.eval(`CivSessionStore.saveCredentials(${JSON.stringify(before.credentials.gameId)},${JSON.stringify({...before.credentials,hostToken:'0123456789abcdef0123456789abcdef'})})`);
 await oldHost.eval('window.__oldTakeoverDocument=true');await oldHost.reload();
 if(await waitUntil(()=>oldHost.eval("!window.__oldTakeoverDocument&&!!document.querySelector('.resume-session')"),20000)<0)throw Error('No saved session for invalid-token check');
 await click(oldHost,'.resume-session');
 if(await waitUntil(()=>oldHost.eval("document.querySelector('#lobby-status').textContent.includes('Could not resume')"),10000)<0)throw Error('Invalid host token was not rejected');
 R.ok('same epoch with an invalid host token cannot change authority',await oldHost.eval("!Net.getCredentials()&&/Host credentials are invalid/.test(document.querySelector('#lobby-status').textContent)"));
 await oldHost.eval(`CivSessionStore.saveCredentials(${JSON.stringify(before.credentials.gameId)},${JSON.stringify(before.credentials)})`);
 await click(oldHost,'.resume-session');
 if(await waitUntil(()=>oldHost.eval("Net.getCredentials()?.role==='host'&&Net.getStatus().phase==='synced'"),25000)<0)throw Error('Original valid host failed to resume');
 await oldHost.cdp.send('Page.navigate',{url:'about:blank'});
 console.log('Waiting for the real 90-second host lease to expire...');
 for(let i=0;i<7;i++){
   if(await newHost.eval("document.querySelector('#btn-host-takeover:not([disabled])')?.getBoundingClientRect().width>0"))break;
   await sleep(15000);console.log('Lease wait '+((i+1)*15)+'s');
 }
 await newHost.eval("window.confirm=message=>{window.__takeoverWarning=message;return true;}");
 await click(newHost,'#btn-host-takeover');
 if(await waitUntil(()=>newHost.eval("Net.getCredentials()?.role==='host'&&Net.getStatus().phase==='synced'"),25000)<0)throw Error('Takeover did not finish: '+JSON.stringify(await newHost.eval("({status:Net.getStatus(),info:UI.debugInfo(),warning:window.__takeoverWarning,toast:document.querySelector('#toast')?.innerText,banner:document.querySelector('#conn-message')?.innerText})")));
 R.ok('takeover requires an explicit warning',await newHost.eval("/lease has expired/i.test(window.__takeoverWarning)"));
 R.ok('new host receives exactly the last confirmed board',JSON.stringify(before.map)===JSON.stringify(await newHost.eval('UI.debugState().map'))&&before.revision===await newHost.eval('UI.debugState().revision'));
 const newPeer=await newHost.eval('Net.getCredentials().hostPeerId');
 if(await waitUntil(()=>observer.eval(`Net.getCredentials()?.hostPeerId===${JSON.stringify(newPeer)}&&Net.getStatus().phase==='synced'`),30000)<0)throw Error('Observer did not follow new host: '+JSON.stringify(await observer.eval('Net.getStatus()')));
 R.ok('observer automatically follows the new authority',true);
 R.ok('new host pauses until the absent seat returns',await newHost.eval("document.querySelector('#game').classList.contains('actions-paused')"));
 const oldRejected=await newHost.eval(`(async()=>{try{await CivSessionApi.heartbeat(${JSON.stringify(before.credentials.gameId)},{hostToken:${JSON.stringify(before.credentials.hostToken)},hostEpoch:1,hostPeerId:${JSON.stringify(before.credentials.hostPeerId)}});return false;}catch(e){return e.code==='host_auth_failed'||e.code==='host_epoch_stale';}})()`);
 R.ok('old host credential cannot renew authority',oldRejected);
 await oldHost.cdp.send('Page.navigate',{url});
 if(await waitUntil(()=>oldHost.eval("!!document.querySelector('.resume-session')"),20000)<0)throw Error('No saved seat to resume');
 await click(oldHost,'.resume-session');
 const joined=await waitUntil(()=>oldHost.eval("Net.getCredentials()?.role==='client'&&Net.getStatus().phase==='synced'"),25000);
 R.ok('old host returns as the same authenticated player',joined>=0&&await oldHost.eval(`Net.getCredentials().seatId===${JSON.stringify(before.credentials.seatId)}`),await oldHost.eval("({status:Net.getStatus(),lobby:document.querySelector('#lobby-status').textContent})"));
 if(joined<0)throw Error('Former host cannot rejoin: all seats are required, so the recovered game is stuck');
 R.ok('returning seat has no host credential or private recovery snapshot',await oldHost.eval('(async()=>{const c=await CivSessionStore.loadCredentials(Net.getCredentials().gameId);return c.role==="client"&&!c.hostToken&&!UI.debugState().turnUndo;})()'));
 await converge(table,before.revision);
 if(await waitUntil(()=>newHost.eval("!document.querySelector('#game').classList.contains('actions-paused')"),15000)<0)throw Error('Recovery remains paused');
 R.ok('all three seats resume the recovered game',true);
 const actor=await newHost.eval('Game.currentPlayer(UI.debugState()).id'),tab=table.tabs[table.profiles.findIndex(p=>p.id===actor)];
 await click(tab,'.fcard[data-card="science"]');await click(tab,'#wiz-start');
 await converge(table,before.revision+1);
 R.ok('a real focus-card action commits after takeover',true);
 for(const t of table.tabs)R.ok(t.name+' has no uncaught browser errors',t.errors.length===0,t.errors);
}catch(e){R.ok('takeover browser test',false,e.stack);}finally{table?.close();R.print();process.exitCode=R.fail?1:0;}})();
