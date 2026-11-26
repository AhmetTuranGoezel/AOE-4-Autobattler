"use strict";
const {reporter,waitUntil}=require('./browser-harness');
const {room,click,settled}=require('./playtest-browser-helpers');
const {install,converge}=require('./runtime-test-helpers');
const {reloadSeat}=require('./production-browser-test');
const R=reporter();
(async()=>{let table;try{
 table=await room(2);const [host,guest]=table.tabs;await install(table);
 // Explicit rare-case fixture: three previously claimed ordinary cards and
 // a fortress. Do not describe this as an organically won, fully played game.
 const result=await host.eval(`(()=>{const s=UI.debugState(),p=s.players[0];s.pendingChoices=[];s.turn.order=s.players.map(p=>p.id);s.turn.index=0;
   s.players.forEach(other=>other.cardPlayed=other.id===p.id);
   s.players[1].tech=2;
   const k=Object.keys(s.map.hexes).find(k=>s.map.hexes[k].fortress);s.map.hexes[k].city={ownerId:p.id,isCapital:false,developed:false,hasWonder:false};
   s.claimedAgendas={[p.id]:Object.fromEntries(Game.victoryCards(s).filter(c=>!c.fortress).map(c=>[c.id,true]))};
   UI.debugSetState(s);return UI.dispatch({type:'CHECK_AGENDAS',payload:{}});})()`);
 if(result.status!=='accepted')throw Error('Victory fixture rejected '+JSON.stringify(result));await converge(table,result.revision);
 R.ok('claiming the fourth card does not end the round early',await host.eval("UI.debugState().phase==='playing'&&Game.getClaimedAgendaCount(UI.debugState(),UI.debugState().players[0].id)===4"));
 await click(host,'#wiz-end-turn');await settled(host);await converge(table,result.revision+1);
 R.ok('opponent still gets their final turn',await guest.eval("UI.debugState().phase==='playing'&&Game.currentPlayer(UI.debugState()).id===UI.debugInfo().localPlayerId"));
 const wheel=await guest.eval('JSON.stringify(UI.debugState().eventWheel)');
 // Ordinary Start of Turn resets cardPlayed. Resolve Science through its UI.
 await click(guest,'.fcard[data-card="science"]');await click(guest,'#wiz-start');await settled(guest);
 const pending=await guest.eval('UI.debugState().pendingChoices[0]');
 if(!pending||pending.playerId!==table.profiles[1].id)throw Error('Expected a guest-owned technology decision');
 await reloadSeat(host);await converge(table,await guest.eval('UI.debugState().revision'));
 R.ok('host reload preserves the guest-owned pending decision',await guest.eval(`UI.debugState().pendingChoices[0]?.id===${JSON.stringify(pending.id)}`)&&await host.eval("!document.querySelector('#pending-skip')&&!document.querySelector('.pending-option')"));
 for(let i=0;i<10&&await guest.eval("!!document.querySelector('#pending-skip')");i++){await click(guest,'#pending-skip');await settled(guest);}
 await click(guest,'#wiz-end-turn');await settled(guest);
 const revision=await guest.eval('UI.debugState().revision');await converge(table,revision);
 for(const t of table.tabs)R.ok(t.name+' sees the same saved winner and victory overlay',await t.eval(`UI.debugState().phase==='gameover'&&UI.debugState().winner.playerId===${JSON.stringify(table.profiles[0].id)}&&!!document.querySelector('.gameover-overlay')`));
 R.ok('Terra victory occurs before the next event',wheel===await host.eval('JSON.stringify(UI.debugState().eventWheel)'));
 await reloadSeat(guest);await converge(table,revision);
 R.ok('guest reload retains the finished game and winner',await guest.eval("UI.debugState().phase==='gameover'&&!!document.querySelector('.gameover-overlay')"));
 R.ok('no uncaught browser errors',table.tabs.every(t=>!t.errors.length),table.tabs.flatMap(t=>t.errors));
}catch(e){R.ok('victory fixture through real peers',false,e.stack);}finally{table?.close();R.print();process.exitCode=R.fail?1:0;}})();
