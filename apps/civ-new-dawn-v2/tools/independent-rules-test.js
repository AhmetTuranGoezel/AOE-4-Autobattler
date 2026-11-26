"use strict";
const fs=require('fs'),path=require('path'),vm=require('vm');
const {reporter}=require('./browser-harness');
const {finishSetup}=require('./production-fixtures');
const R=reporter(),ctx=vm.createContext({console,structuredClone});ctx.window=ctx;
for(const f of ['rules-data.js','tile-art.js','game.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),ctx);
const Game=vm.runInContext('Game',ctx);
const fresh=()=>Game.createState([Game.createPlayer('a','A','#e88b24'),Game.createPlayer('b','B','#d94747')]);
// Expected paths transcribed from the official English FAQ p1, not computed
// by the production implementation: next after 24 is 15, then continue.
for(const [start,amount,end,tabs] of [[22,4,16,[4]],[23,4,17,[4]],[24,5,19,[4]],
 [22,8,20,[4,4]],[24,11,15,[4,4]],[0,14,14,[2,2,3,3]]]){
 const s=fresh(),p=s.players[0];p.tech=start;s.pendingChoices=[];
 Game.advanceTech(s,p,amount);
 R.ok(`FAQ dial ${start}+${amount} ends at ${end}`,p.tech===end,p.tech);
 R.ok(`FAQ dial ${start}+${amount} offers every crossed tab`,JSON.stringify(s.pendingChoices.map(c=>c.techLevel))===JSON.stringify(tabs),s.pendingChoices.map(c=>c.techLevel));
}
// Real setup actions, so a synthetic grass fortress cannot hide this rule.
const s=finishSetup(Game,fresh()),forts=Object.values(s.map.hexes).filter(h=>h.fortress);
R.ok('Terra p11: every placed fortress is forest terrain',forts.length===2&&forts.every(h=>h.terrain==='forest'));
// Terra p8: finish the round before victory, then cards/wonders/friendly spaces.
// Rare scoring positions are deliberately fixtures, not full played games.
// Use the dealt normal cards plus fort ownership to supply four real claims.
function winnerFixture(){const s=finishSetup(Game,fresh());s.pendingChoices=[];s.turn.index=0;
 const a=s.players.find(p=>p.id===s.turn.order[0]),b=s.players.find(p=>p.id!==a.id);
 for(const p of s.players)p.cardPlayed=true;
 for(const h of Object.values(s.map.hexes))if(h.fortress)h.city={ownerId:a.id,isCapital:false,developed:false};
 s.claimedAgendas={[a.id]:Object.fromEntries(Game.victoryCards(s).filter(c=>!c.fortress).map(c=>[c.id,true]))};
 return {s,a,b};
}
{
 let {s,a,b}=winnerFixture();const before=JSON.stringify(s.eventWheel);
 let r=Game.tryApplyAction(s,{type:'END_TURN',payload:{}},{actorId:a.id,role:'player'});
 R.ok('Terra: a qualifying player does not end the game midway through the round',r.accepted&&r.state.phase==='playing',r.code);
 s=r.state;s.pendingChoices=[];Game.getPlayer(s,b.id).cardPlayed=true;
 r=Game.tryApplyAction(s,{type:'END_TURN',payload:{}},{actorId:b.id,role:'player'});
 R.ok('Terra: the final player ends the game before the event dial moves',r.accepted&&r.state.phase==='gameover'&&r.state.winner.playerId===a.id&&JSON.stringify(r.state.eventWheel)===before,r.code);
}
for(const criterion of ['cards','wonders','spaces']){
 const s=finishSetup(Game,Game.createState(['a','b','c'].map((id,i)=>Game.createPlayer(id,id,Game.SEAT_COLORS[i]))));
 const [a,b,c]=s.players;s.turn.order=[a.id,b.id,c.id];s.turn.index=2;s.pendingChoices=[];c.cardPlayed=true;
 const forts=Object.values(s.map.hexes).filter(h=>h.fortress);
 forts[0].city={ownerId:a.id};forts[1].city={ownerId:b.id};
 if(criterion==='cards')forts[2].city={ownerId:b.id};
 const ordinary=Game.victoryCards(s).filter(card=>!card.fortress);
 s.claimedAgendas=Object.fromEntries([a,b].map(p=>[p.id,Object.fromEntries(ordinary.map(card=>[card.id,true]))]));
 // Make A first in the player list; B must win by the documented criterion,
 // not by sort stability. Give A a lower-priority advantage where possible.
 const ac=Object.values(s.map.hexes).find(h=>h.city?.ownerId===a.id&&h.city.isCapital);
 const bc=Object.values(s.map.hexes).find(h=>h.city?.ownerId===b.id&&h.city.isCapital);
 if(criterion==='cards')ac.city.hasWonder=true;
 if(criterion==='wonders')bc.city.hasWonder=true;
 const target=Object.values(s.map.hexes).find(h=>h.active&&!h.city&&!h.cityState&&!h.fortress&&!h.control&&h.terrain!=='water');
 target.control={ownerId:criterion==='wonders'?a.id:b.id,fortified:false};
 const r=Game.tryApplyAction(s,{type:'END_TURN',payload:{}},{actorId:c.id,role:'player'});
 R.ok('Victory tiebreak uses '+criterion+' in the official priority',r.accepted&&r.state.phase==='gameover'&&r.state.winner.playerId===b.id,{code:r.code,winner:r.state.winner});
}
R.print();process.exitCode=R.fail?1:0;
