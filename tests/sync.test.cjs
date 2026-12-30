'use strict';
// Локальный контрактный тест: SDK заменён имитацией, реальные запросы не отправляются.
const vm=require('node:vm'), fs=require('node:fs'), assert=require('node:assert/strict'), path=require('node:path');
const script=fs.readFileSync(path.join(__dirname,'../firebase-sync.js'),'utf8');
const blank=()=>({events:[],tasks:[],subjects:[],exams:[],marks:{},demo:false,theme:'light',sleep:8.5,buffer:3});
const copy=x=>JSON.parse(JSON.stringify(x));
let cloud={},listeners=new Map(),writes=0;
function emit(key){for(const fn of listeners.get(key)||[])fn({val:()=>copy(cloud[key]||null)})}
function mockRef(key,client){
 const ckey=key+'|'+client.name;
 return {
  on(event,fn){if(key==='.info/connected'){client.connection=fn;fn({val:()=>client.online});return;}if(!listeners.has(key))listeners.set(key,new Set());listeners.get(key).add(fn);fn({val:()=>copy(cloud[key]||null)})},
  off(event,fn){listeners.get(key)?.delete(fn);if(key==='.info/connected')client.connection=null;},
  async update(u){if(!client.online)throw Error('offline');writes++;const value=cloud[key]||{};for(const [k,v] of Object.entries(u)){const [group,id]=k.split('/');if(id){value[group] ||= {};if(v===null)delete value[group][id];else value[group][id]=copy(v);}else value[group]=copy(v)}cloud[key]=value;emit(key)},
  async once(){return {val:()=>copy(cloud[key]||null)}}
 }
}
function makeClient(name,uid){
 const client={name,online:true,updates:[],nodes:{},locked:true,errors:[]};
 const node=id=>client.nodes[id] ||= {hidden:true,value:'',dataset:{},disabled:false,textContent:'',addEventListener(e,fn){this[e]=fn}};
 const auth={setPersistence:async()=>{},onAuthStateChanged(fn){client.authChange=fn;fn(null)},signInWithEmailAndPassword:async(email,password)=>{client.loginArgs=[email,password];client.authChange({uid})},signOut:async()=>client.authChange(null)};
 const authFactory=()=>auth;authFactory.Auth={Persistence:{SESSION:'session'}};
 const ctx=vm.createContext({firebase:{initializeApp(){},auth:authFactory,database:()=>({ref:key=>mockRef(key,client)})},document:{getElementById:node},window:{addEventListener(){}},alert(){},console});
 vm.runInContext(script+'\nthis.exported={CloudSync,CloudCodec};',ctx);
 Object.assign(client,ctx.exported);
 client.start=()=>client.CloudSync.start({blank,validate:()=>true,onState:s=>{client.state=copy(s);client.locked=false;client.updates.push(copy(s))},onLock:()=>{client.state=null;client.locked=true},onError:e=>client.errors.push(e)});
 client.login=()=>client.authChange({uid});
 client.disconnect=()=>{client.online=false;client.connection({val:()=>false})};
 return client;
}
const task=(id,title)=>({id,title,cat:'home',due:'2027-01-01',duration:30,actual:0,done:false});
(async()=>{
 const A=makeClient('A','family'),B=makeClient('B','family'),C=makeClient('C','other');
 await Promise.all([A.start(),B.start(),C.start()]);
 assert.equal(A.locked,true);assert.equal(writes,0);
 A.nodes.loginPassword.value='5678';await A.nodes.loginForm.submit({preventDefault(){}});assert.deepEqual(A.loginArgs,['lifebalance@apprentice-planner.firebaseapp.com','LB-PIN-5678']);B.login();C.login();
 assert.equal(A.state.tasks.length,0);assert.equal(B.state.tasks.length,0);
 const before=copy(A.state);A.state.tasks.push(task('t-1','Математика'));
 let patch=copy(A.CloudCodec.patch(before,A.state));assert.deepEqual(Object.keys(patch),['tasks/t-1']);
 assert.equal(A.CloudSync.save(A.state),true);
 assert.equal(B.state.tasks[0].title,'Математика');assert.equal(C.state.tasks.length,0);
 B.state.tasks.push(task('t-2','Русский'));
 B.CloudSync.save(B.state);assert.equal(A.state.tasks.length,2);
 A.state.tasks.find(t=>t.id==='t-1').done=true;A.state.tasks.find(t=>t.id==='t-1').actual=30;
 A.CloudSync.save(A.state);
 assert.equal(B.state.tasks.find(t=>t.id==='t-1').done,true);assert.equal(B.state.tasks.length,2);
 B.state.tasks=B.state.tasks.filter(t=>t.id!=='t-2');B.CloudSync.save(B.state);
 assert.equal(A.state.tasks.length,1);
 A.state.events.push({id:'e1',title:'Вокал',cat:'music',date:'2027-01-01',start:'17:00',duration:60,repeat:true,days:[0,2]});
 A.state.marks['e1@2027-01-01']={done:true,actual:60};A.CloudSync.save(A.state);
 assert.deepEqual(B.state.events[0].days,[0,2]);assert.equal(B.state.marks['e1@2027-01-01'].actual,60);
 A.state.subjects.push({id:'s1',name:'Математика',target:90});A.state.exams.push({id:'x1',subject:'s1',date:'2027-01-01',score:85});A.CloudSync.save(A.state);assert.equal(B.state.exams[0].score,85);
 const normalized=copy(A.CloudCodec.unpack({events:{e2:{id:'e2',title:'Разовое',cat:'music',date:'2027-01-01',start:'17:00',duration:30,repeat:false}}},blank()));
 assert.deepEqual(normalized.events[0].days,[]);
 const last=copy(A.state),count=writes;A.disconnect();A.state.tasks.push(task('t-3','Офлайн'));assert.equal(A.CloudSync.save(A.state),false);assert.equal(writes,count);assert.deepEqual(copy(A.CloudSync.snapshot()),last);
 B.authChange(null);assert.equal(B.locked,true);assert.equal(B.CloudSync.canWrite(),false);assert.equal(B.state,null);
 A.login(); assert.equal(A.state.tasks.length,1);
 const rules=JSON.parse(fs.readFileSync(path.join(__dirname,'../database.rules.json'),'utf8')).rules;
 assert.equal(rules['.read'],false);assert.equal(rules['.write'],false);assert.equal(rules.lifebalance.$uid['.read'],'auth != null && auth.uid === $uid');assert.equal(rules.lifebalance.$uid['.write'],'auth != null && auth.uid === $uid');
 console.log('OK: login gate, same-account updates, separate paths, add/edit/delete, events/marks/exams, offline refusal, logout, cloud rules structure.');
 console.log('Mock SDK test only; does not validate actual Firebase service or deployed security rules.');
})().catch(e=>{console.error(e);process.exitCode=1});
