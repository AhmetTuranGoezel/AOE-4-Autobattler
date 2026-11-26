"use strict";
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {reporter}=require('./browser-harness'),R=reporter();
const source=fs.readFileSync(require('node:path').join(__dirname,'../ui.js'),'utf8');
const lifted=source.match(/\n(  async function heartbeatHost\([\s\S]*?\n  \})/)[1];
function scope(){
 let resolve,reject;
 const pending=new Promise((yes,no)=>{resolve=yes;reject=no;});
 const s={sessionCredentials:{gameId:'old',role:'host',hostToken:'token',hostEpoch:1,hostPeerId:'old-peer'},
  heartbeatTimer:null,backupFailure:null,readOnlySession:false,HEARTBEAT_MS:20000,state:{revision:4},
  requests:[],resumed:[],saved:0,painted:0,timers:0,
  clearTimeout(){},setTimeout(){s.timers++;return 1;},
  CivSessionApi:{heartbeat:async(id,body)=>{s.requests.push({id,body});return pending;}},
  saveSessionCredentials:async()=>{s.saved++;},recoverAuthoritativeState:async()=>{},Net:{broadcast(){}},
  resumeSavedSession:async id=>{s.resumed.push(id);},updateNetworkChrome:()=>{s.painted++;}};
 vm.createContext(s);vm.runInContext(lifted,s);
 return {s,resolve,reject,run:()=>vm.runInContext('heartbeatHost()',s)};
}
(async()=>{try{
 for(const change of ['leave','new-game','new-authority'])for(const outcome of ['success','failure']){
  const {s,run,resolve,reject}=scope(),old=s.sessionCredentials,request=run();
  if(change==='leave')s.sessionCredentials=null;
  else if(change==='new-game')s.sessionCredentials={gameId:'new',role:'host',hostToken:'new-token',hostEpoch:1};
  else old.hostEpoch++;
  if(outcome==='success')resolve({leaseUntil:999});else reject(Object.assign(Error('revoked'),{code:'host_auth_failed'}));
  await request;
  R.ok(`${change}: delayed ${outcome} cannot affect the current session`,s.backupFailure===null&&!s.readOnlySession&&!s.saved&&!s.painted&&!s.timers&&!s.resumed.length&&!old.leaseUntil);
 }
 {
  const {s,run,resolve}=scope(),request=run();resolve({leaseUntil:999});await request;
  R.ok('current authority renews its lease and schedules the next heartbeat',s.sessionCredentials.leaseUntil===999&&s.saved===1&&s.timers===1&&s.painted===1);
 }
 {
  const {s,run,reject}=scope(),request=run();reject(Object.assign(Error('revoked'),{code:'host_auth_failed'}));await request;
  assert.deepEqual(Array.from(s.resumed),['old']);
  R.ok('current revoked authority resumes its own saved seat exactly once',s.readOnlySession&&s.timers===0);
 }
}catch(e){R.ok('heartbeat isolation',false,e.stack);}R.print();process.exitCode=R.fail?1:0;})();
