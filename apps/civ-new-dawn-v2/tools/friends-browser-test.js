"use strict";
process.env.CIV_BROWSER_LATENCY_MS='500';
const {reporter,waitUntil,sleep}=require('./browser-harness');
const {room,click,hex,settled}=require('./playtest-browser-helpers');
const {reloadSeat}=require('./production-browser-test');
process.env.CIV_BROWSER_LATENCY_MS='500';
const R=reporter();
const canonical=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
async function agree(table){
 const revision=await table.tabs[0].eval('UI.debugState().revision');
 if(await waitUntil(async()=>(await Promise.all(table.tabs.map(t=>t.eval(`UI.debugState()?.revision===${revision}&&!Net.getStatus().pendingActionId&&!document.querySelector('#game').classList.contains('actions-paused')`)))).every(Boolean),30000)<0)throw Error('Session failed to converge at r'+revision);
 // Only public fields: foreign pending choices and private stacks deliberately differ.
 const states=await Promise.all(table.tabs.map(t=>t.eval('(()=>{const s=UI.debugState();return {revision:s.revision,phase:s.phase,map:s.map,players:s.players,turn:s.turn,eventWheel:s.eventWheel,claimedAgendas:s.claimedAgendas,winner:s.winner};})()')));
 if(!states.every(s=>canonical(s)===canonical(states[0])))throw Error('Public state disagreement at r'+revision);
 return revision;
}
async function resume(table,tab,label){
 const id=await tab.eval('Net.getCredentials().seatId'),before=await agree(table);
 await reloadSeat(tab);await agree(table);
 R.ok(label+' preserves the seat and confirmed revision',await tab.eval(`Net.getCredentials().seatId===${JSON.stringify(id)}&&UI.debugState().revision===${before}`));
}
async function choices(table,reload=false){
 for(let guard=0;guard<30;guard++){
   const c=await table.tabs[0].eval('UI.debugState().pendingChoices?.[0]||null');if(!c)return;
   const tab=table.tabs[table.profiles.findIndex(p=>p.id===c.playerId)];
   if(reload){await resume(table,tab,'Pending decision reload');reload=false;}
   // Independent government-event decisions may be visible concurrently.
   // Controls must always belong to a choice owned by this authenticated seat.
   for(const other of table.tabs.filter(t=>t!==tab))if(await other.eval("document.querySelectorAll('#wizard .pending-option,#pending-skip').length>0 && !UI.debugState().pendingChoices.some(c=>c.playerId===UI.debugInfo().localPlayerId)"))throw Error('Foreign seat sees decision controls');
   if(c.optional)await click(tab,'#pending-skip');
   else if(c.options?.some(o=>!o.disabled))await click(tab,'.pending-option:not([disabled])');
   else if(c.hexKeys?.length)await hex(tab,c.hexKeys[0]);
   else throw Error('Unsupported actual decision '+JSON.stringify(c));
   await settled(tab);await agree(table);
 }
 throw Error('Decision queue did not drain');
}
async function setup(table){
 for(let i=0;i<table.tabs.length;i++){
   const tab=table.tabs[i],leader=['china','egypt','france','rome','indonesia'][i];
   await click(tab,`[data-preview-leader="${leader}"]`);await click(tab,'#leader-confirm');await settled(tab);await agree(table);
   R.ok('seat '+(i+1)+' chooses its civilization through the selector',await tab.eval(`Game.getPlayer(UI.debugState(),UI.debugInfo().localPlayerId).leaderId===${JSON.stringify(leader)}`));
 }
 await click(table.tabs[0],'#lobby-start');await settled(table.tabs[0]);await agree(table);
 let guestReloaded=false,hostReloaded=false;
 for(let guard=0;guard<20;guard++){
   const next=await table.tabs[0].eval('({phase:UI.debugState().phase,step:UI.debugState().setup.phase,id:UI.debugState().setup.order[UI.debugState().setup.turnIndex]})');
   if(next.phase==='playing')break;
   const tab=table.tabs[table.profiles.findIndex(p=>p.id===next.id)];
   if(!guestReloaded){await resume(table,table.tabs[1],'Guest setup reload');guestReloaded=true;}
   if(next.step==='fortress'){
     const k=await tab.eval('[...Game.getValidFortressHexes(UI.debugState())][0]');await hex(tab,k);
   }else{
     if(!hostReloaded){await resume(table,table.tabs[0],'Host setup reload');hostReloaded=true;}
     const plan=await tab.eval('(()=>{const s=UI.debugState(),tileId=s.setup.playerTiles[UI.debugInfo().localPlayerId][0];for(const k of Object.keys(s.map.hexes)){const p=Game.tilePlacementFor(s,tileId,k,0);if(p)return {k,rotation:p.rotation};}})()');
     if(!plan)throw Error('No capital placement in live setup');
     for(let turn=0;turn<6&&await tab.eval('UI.debugInfo().tilePlacement.rotation')!==plan.rotation;turn++)await click(tab,'#rot-inc');
     if(await tab.eval('UI.debugInfo().tilePlacement.rotation')!==plan.rotation)throw Error('Rotation control did not reach the requested orientation');
     await hex(tab,plan.k);
   }
   await settled(tab);await agree(table);
 }
 R.ok(table.tabs.length+' seats finish setup using map clicks',await table.tabs[0].eval("UI.debugState().phase==='playing'"));
 await choices(table);
}
async function card(table,tab,type,reloadMovement){
 await click(tab,`.fcard[data-card="${type}"]`);await click(tab,'#wiz-start');await settled(tab);
 if(type==='culture'){
   for(let i=0;i<2;i++){
     const info=await tab.eval('UI.debugInfo()');if(info.subPhase!=='placing_control')break;
     if(!info.validHexes.length)break;
     await hex(tab,info.validHexes[0]);await settled(tab);
   }
   if(await tab.eval("!!document.querySelector('#wiz-done')"))await click(tab,'#wiz-done');
 }else if(type==='economy'||type==='military'){
   const origin=await tab.eval(`(()=>{const s=UI.debugState(),p=Game.getPlayer(s,UI.debugInfo().localPlayerId),u=p.${type==='economy'?'caravans':'armies'}.find(u=>!u.movedThisCard);return u.position||Object.keys(s.map.hexes).find(k=>s.map.hexes[k].city?.ownerId===p.id);})()`);
   await hex(tab,origin);
   const dest=await tab.eval('(()=>{const s=UI.debugState(),i=UI.debugInfo();return i.validHexes.find(k=>{const h=s.map.hexes[k];return !h.city&&!h.cityState&&!h.barbarian&&!h.fortress&&!h.control;});})()');
   if(dest)await hex(tab,dest);
   if(reloadMovement){const draft=await tab.eval('UI.debugInfo().movement');await resume(table,tab,'Movement draft reload');R.ok('draft allowance and route survive reload',canonical(draft)===canonical(await tab.eval('UI.debugInfo().movement')));}
   await click(tab,'#bc-done');await settled(tab);await choices(table);
   if(await tab.eval("!!document.querySelector('#wiz-finish-card')"))await click(tab,'#wiz-finish-card');
 }
 await settled(tab);await agree(table);
}
(async()=>{try{
 for(const count of (process.argv.includes('--five-only')?[5]:[2,5])){let table;try{
   console.log('Starting '+count+' independent browser profiles at 500ms packet latency');
   table=await room(count);await setup(table);
   const start=await agree(table),kinds=new Set();let pendingReloaded=false,movementReloaded=false;
   // Six rounds, 42 turns total across the two sessions. No seeded board or
   // dispatch calls: choices, movement, card resolution and turns use controls.
   for(let n=0;n<count*6;n++){
     await choices(table);
     const id=await table.tabs[0].eval('Game.currentPlayer(UI.debugState()).id'),tab=table.tabs[table.profiles.findIndex(p=>p.id===id)];
     const type=['science','culture','economy','military'][Math.floor(n/count)%4];
     await card(table,tab,type,!movementReloaded&&(type==='economy'||type==='military'));if(type==='economy'||type==='military')movementReloaded=true;
     kinds.add(type);
     const pending=await table.tabs[0].eval('UI.debugState().pendingChoices.length');
     await choices(table,pending>0&&!pendingReloaded);if(pending)pendingReloaded=true;
     if(n===count)await resume(table,table.tabs[0],'Host ordinary turn reload');
     if(n===count+1){await sleep(3000);await resume(table,table.tabs[1],'Guest ordinary turn reload');}
     const endBefore=await agree(table);
     await click(tab,'#wiz-end-turn');await settled(tab);
     if(await waitUntil(()=>table.tabs[0].eval(`UI.debugState().revision>${endBefore}&&Game.currentPlayer(UI.debugState()).id!==${JSON.stringify(id)}`),15000)<0)
       throw Error('End Turn did not pass to the next seat: '+JSON.stringify(await tab.eval('({info:UI.debugInfo(),turn:UI.debugState().turn,players:UI.debugState().players.map(p=>({id:p.id,cardPlayed:p.cardPlayed})),last:UI.debugState().lastAction,log:UI.debugState().log.slice(-8),toast:document.querySelector("#toast")?.innerText,net:Net.getStatus()})')));
     await agree(table);
     console.log(count+' seats: completed turn '+(n+1)+' ('+type+')');
   }
   R.ok(count+' seats play six complete rounds with identical public state',await table.tabs[0].eval('UI.debugState().turn.round===7'));
   R.ok(count+' seats resolve four different card types',kinds.size===4);
   R.info(count+'-seat sustained session',`${count*6} turns; ${await agree(table)-start} confirmed revisions after setup`);
   for(const t of table.tabs)R.ok(t.name+' has no uncaught browser errors',t.errors.length===0,t.errors);
 }finally{table?.close();}}
}catch(e){R.ok('actual interface session',false,e.stack);}finally{R.print();process.exitCode=R.fail?1:0;}})();
