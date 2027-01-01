import test from 'node:test';import assert from 'node:assert/strict';
import {createHandler,firebaseProvider} from './worker.mjs';import {fixtures} from './test-support.mjs';import {harareDate,nextDate,op} from '../mobile/src/domain.js';
const PASS='Test-Fictional-Password123';
function setup(){const {env,provider}=fixtures(),handler=createHandler({providerFactory:()=>provider});async function call(path,{method='POST',data,token,origin}={}){const req=new Request('https://preview.example.test/api/mobile'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(origin?{Origin:origin}:{})},...(method==='POST'?{body:JSON.stringify(data||{})}:{})});const r=await handler(req,env);return {status:r.status,data:await r.json()}}async function user(email){assert.equal((await call('/register',{data:{email,password:PASS}})).status,202);assert.equal((await call('/login',{data:{email,password:PASS}})).status,403);provider.users.get(email).verified=true;const r=await call('/login',{data:{email,password:PASS}});assert.equal(r.status,200);assert.equal(r.data.setup_required,true);return r.data.access_token}async function owner(email,name='Lodge A'){const token=await user(email);const r=await call('/onboard',{token,data:{name:'Owner',mode:'owner',property:name}});assert.equal(r.status,201);return {token,actor:r.data.actor,email}}return {call,user,owner,provider,env}}
const room=number=>op('room_add',{number,name:'Deluxe',description:'Test room',beds:'Queen',kind:'Suite',capacity:2,rate_cents:5000,active:true});
test('email verification, login, isolated property creation, signout and no password stored',async()=>{const f=setup();const a=await f.owner('a@example.test'),b=await f.owner('b@example.test','Lodge B');assert.notEqual(a.actor.property_id,b.actor.property_id);const r=await f.call('/operations',{token:a.token,data:room('101')});assert.equal(r.status,200);const sa=await f.call('/snapshot',{token:a.token,method:'GET'}),sb=await f.call('/snapshot',{token:b.token,method:'GET'});assert.equal(sa.data.rooms.length,1);assert.equal(sb.data.rooms.length,0);assert.equal((await f.call('/snapshot',{method:'GET'})).status,401);assert.equal((await f.call('/logout',{token:a.token})).status,200);assert.equal((await f.call('/snapshot',{token:a.token,method:'GET'})).status,401);assert.equal(f.env.DB.db.prepare('SELECT count(*) n FROM members').get().n,2);assert.ok(!JSON.stringify(f.env.DB.db.prepare('SELECT * FROM members').all()).includes(PASS));assert.ok(!JSON.stringify(f.env.DB.db.prepare('SELECT * FROM sessions').all()).includes(b.token));assert.equal((await f.call('/snapshot',{token:b.token,method:'GET',origin:'https://evil.test'})).status,403)});
test('email-bound one-time cashier invitation; no owner elevation, cross-property revoke or duplicate redemption',async()=>{const f=setup(),a=await f.owner('a@example.test'),b=await f.owner('b@example.test');const invite=(await f.call('/invite',{token:a.token,data:{email:'cashier@example.test'}})).data.code;assert.match(invite,/^[a-f0-9]{64}$/);const wrong=await f.user('wrong@example.test');assert.equal((await f.call('/onboard',{token:wrong,data:{mode:'cashier',name:'Wrong',code:invite}})).status,403);const c=await f.user('cashier@example.test');const joined=await f.call('/onboard',{token:c,data:{mode:'cashier',name:'Reception',code:invite}});assert.equal(joined.status,201);assert.equal(joined.data.actor.role,'cashier');assert.equal(joined.data.actor.property_id,a.actor.property_id);assert.equal((await f.call('/onboard',{token:c,data:{mode:'owner',name:'Unauthorized',property:'Other'}})).data.actor.role,'cashier');assert.equal((await f.call('/invite',{token:c,data:{email:'new@example.test'}})).status,403);assert.equal((await f.call('/operations',{token:c,data:room('102')})).status,422);assert.equal((await f.call('/staff/revoke',{token:b.token,data:{uid:joined.data.actor.id}})).status,404);assert.equal((await f.call('/staff/revoke',{token:a.token,data:{uid:joined.data.actor.id}})).status,200);assert.equal((await f.call('/snapshot',{token:c,method:'GET'})).status,403);assert.notEqual((await f.call('/login',{data:{email:'cashier@example.test',password:PASS}})).status,200)});
test('owner receives cashier payment once; replay mismatch rejects, conflicting bookings and overpayment blocked',async()=>{const f=setup(),a=await f.owner('a@example.test');const eve=room('101');assert.equal((await f.call('/operations',{token:a.token,data:eve})).status,200);const inv=(await f.call('/invite',{token:a.token,data:{email:'c@example.test'}})).data.code,c=await f.user('c@example.test');await f.call('/onboard',{token:c,data:{mode:'cashier',name:'Cashier',code:inv}});
 const data={check_in:harareDate(),check_out:nextDate(harareDate(),1),guests:1,guest_name:'Fictional Guest',guest_email:'guest@example.test',guest_phone:'0000000',room_id:eve.id};const b=op('booking_create',data);assert.equal((await f.call('/operations',{token:c,data:b})).status,200);const collision=await f.call('/operations',{token:c,data:op('booking_create',data)});assert.equal(collision.status,422);
 const i=op('invoice_issue',{booking_request_id:b.id,customer:'',items:[],expected_total_cents:5000});assert.equal((await f.call('/operations',{token:c,data:i})).status,200);
 const rec=op('receipt_record',{invoice_id:i.id,amount_cents:5000,method:'cash',payment_ref:''});assert.equal((await f.call('/operations',{token:c,data:rec})).status,200);assert.equal((await f.call('/operations',{token:c,data:rec})).data.replayed,true);assert.equal((await f.call('/operations',{token:c,data:{...rec,data:{...rec.data,amount_cents:4000}}})).status,409);assert.equal((await f.call('/operations',{token:c,data:op('receipt_record',{...rec.data,amount_cents:1})})).status,422);
 const s=await f.call('/snapshot',{token:a.token,method:'GET'});assert.equal(s.data.receipts.length,1);assert.equal(s.data.receipts[0].amount_cents,5000);assert.equal(s.data.invoices[0].paid_cents,5000);assert.equal(s.data.bookings[0].payment_status,'paid');assert.equal((await f.call('/fiscal/test-status',{token:a.token})).status,503);assert.equal(f.env.DB.db.prepare('SELECT count(*) n FROM operations WHERE next_state IS NOT NULL').get().n,0)});
test('verify reset/resend and rate throttle; disabled config fails closed',async()=>{const f=setup();const email='verify@example.test';await f.call('/register',{data:{email,password:PASS}});assert.equal((await f.call('/resend',{data:{email,password:PASS}})).status,200);assert.equal((await f.call('/reset',{data:{email}})).status,200);assert.deepEqual(f.provider.calls.map(x=>x[0]),['register','resend','reset']);for(let i=0;i<3;i++)await f.call('/reset',{data:{email}});assert.equal((await f.call('/reset',{data:{email}})).status,429);f.env.ACCOUNTS_ENABLED='false';assert.equal((await f.call('/health',{method:'GET'})).data.enabled,false);assert.equal((await f.call('/register',{data:{email,password:PASS}})).status,503)});
test('Firebase adapter uses verification email and verified account lookup, no REST credential leakage',async()=>{const calls=[];let verified=false;const fetcher=async(url,opt)=>{assert.match(url,/^https:\/\/identitytoolkit\.googleapis\.com\/v1\/accounts:/);const action=url.split('accounts:')[1].split('?')[0],data=JSON.parse(opt.body);calls.push(action);const payload=action==='lookup'?{users:[{localId:'uid',email:'test@example.test',emailVerified:verified}]}:{localId:'uid',idToken:'fixture-token'};return new Response(JSON.stringify(payload),{status:200})};const p=firebaseProvider({FIREBASE_API_KEY:'fixture'},fetcher);await p.register('test@example.test',PASS);assert.deepEqual(calls,['signUp','sendOobCode']);await assert.rejects(p.login('test@example.test',PASS),e=>e.status===403);verified=true;assert.deepEqual(await p.login('test@example.test',PASS),{uid:'uid',email:'test@example.test'});await p.reset('test@example.test');assert.equal(calls.at(-1),'sendOobCode')});
test('Firebase configuration, transport, and malformed responses fail closed without leaking provider data',async()=>{
 const error=(code,status=400)=>new Response(JSON.stringify({error:{message:code+' : private diagnostic'}}),{status});
 for(const code of ['OPERATION_NOT_ALLOWED','API_KEY_SERVICE_BLOCKED','API_KEY_INVALID','UNKNOWN_PROVIDER_ERROR']){
  const p=firebaseProvider({FIREBASE_API_KEY:'fixture'},async()=>error(code));
  for(const invoke of [()=>p.register('test@example.test',PASS),()=>p.reset('test@example.test'),()=>p.login('test@example.test',PASS),()=>p.resend('test@example.test',PASS)]){
   await assert.rejects(invoke(),e=>e.status===503&&!e.message.includes(code)&&!e.message.includes('private'));
  }
 }
 for(const fetcher of [async()=>{throw new Error('private transport')},async()=>new Response('not JSON',{status:502}),async()=>new Response('null',{status:200})]){
  const p=firebaseProvider({FIREBASE_API_KEY:'fixture'},fetcher);
  await assert.rejects(p.register('test@example.test',PASS),e=>e.status===503);
 }
 const p=firebaseProvider({FIREBASE_API_KEY:'fixture'},async()=>error('TOO_MANY_ATTEMPTS_TRY_LATER'));
 await assert.rejects(p.reset('test@example.test'),e=>e.status===429);
});
test('only known duplicate or unknown reset is suppressed; verification failures stay visible',async()=>{
 let calls=[];
 const make=code=>firebaseProvider({FIREBASE_API_KEY:'fixture'},async(url,opt)=>{
  calls.push([url.split('accounts:')[1].split('?')[0],JSON.parse(opt.body).requestType]);
  return new Response(JSON.stringify({error:{message:code}}),{status:400});
 });
 await make('EMAIL_EXISTS').register('test@example.test',PASS);
 assert.deepEqual(calls,[['signUp',undefined]]);
 await make('EMAIL_NOT_FOUND').reset('test@example.test');
 await assert.rejects(make('EMAIL_NOT_FOUND').register('test@example.test',PASS),e=>e.status===503);
 await assert.rejects(make('INVALID_LOGIN_CREDENTIALS').login('test@example.test',PASS),e=>e.status===401);
 await assert.rejects(make('WEAK_PASSWORD').register('test@example.test',PASS),e=>e.status===400);
 const p=firebaseProvider({FIREBASE_API_KEY:'fixture'},async(url)=>url.includes('sendOobCode')?new Response(JSON.stringify({error:{message:'OPERATION_NOT_ALLOWED'}}),{status:400}):new Response(JSON.stringify({idToken:'token'})));
 await assert.rejects(p.register('test@example.test',PASS),e=>e.status===503);
 await assert.rejects(p.resend('test@example.test',PASS),e=>e.status===503);
});
test('pilot restricts all authentication routes to the configured email',async()=>{
 const f=setup();f.env.PILOT_ALLOWED_EMAIL='pilot@example.test';
 for(const path of ['/register','/login','/reset','/resend']){
  assert.equal((await f.call(path,{data:{email:'other@example.test',password:PASS}})).status,403);
 }
 assert.equal(f.provider.calls.length,0);
 assert.equal((await f.call('/register',{data:{email:'pilot@example.test',password:PASS}})).status,202);
});
test('private two-role pilot allows only approved identities and prevents receptionist owner elevation',async()=>{
 const f=setup();f.env.PILOT_ALLOWED_EMAIL='cashier@example.test';f.env.PILOT_OWNER_EMAIL='owner@example.test';
 for(const path of ['/register','/login','/reset','/resend']){
  assert.equal((await f.call(path,{data:{email:'unknown@example.test',password:PASS}})).status,403);
 }
 const cashier=await f.user('cashier@example.test');
 assert.equal((await f.call('/onboard',{token:cashier,data:{mode:'owner',name:'Cashier',property:'Forbidden'}})).status,403);
 const ownerToken=await f.user('owner@example.test');
 assert.equal((await f.call('/onboard',{token:ownerToken,data:{mode:'cashier',name:'Owner',code:'f'.repeat(64)}})).status,403);
 assert.equal((await f.call('/onboard',{token:ownerToken,data:{mode:'owner',name:'Owner',property:'Pilot property'}})).status,201);
 assert.equal((await f.call('/invite',{token:ownerToken,data:{email:'unknown@example.test'}})).status,403);
 const invite=await f.call('/invite',{token:ownerToken,data:{email:'cashier@example.test'}});assert.equal(invite.status,201);
 assert.equal((await f.call('/onboard',{token:cashier,data:{mode:'cashier',name:'Reception',code:invite.data.code}})).data.actor.role,'cashier');
 assert.equal((await f.call('/invite',{token:cashier,data:{email:'unknown@example.test'}})).status,403);
 assert.equal((await f.call('/snapshot',{token:cashier,method:'GET'})).status,200);
 f.env.PILOT_ALLOWED_EMAIL='';assert.equal((await f.call('/snapshot',{token:cashier,method:'GET'})).status,503);
 assert.equal((await f.call('/logout',{token:cashier})).status,200);
});

test('late committed receipt replay recovers a lost acknowledgement without accepting old new operations',async()=>{
 const originalNow=Date.now,t0=Date.now();
 try{
  const {syncQueue,ApiError}=await import('../mobile/src/api.js');
  const {offlineValid}=await import('../mobile/src/storage.js');
  assert.equal(offlineValid({lastAuthorizedAt:t0},t0-1),false);
  assert.equal(offlineValid({lastAuthorizedAt:t0},t0+86400000),true);
  assert.equal(offlineValid({lastAuthorizedAt:t0},t0+86400001),false);
  const f=setup(),a=await f.owner('a@example.test');
  const r=room('101');assert.equal((await f.call('/operations',{token:a.token,data:r})).status,200);
  const invite=(await f.call('/invite',{token:a.token,data:{email:'c@example.test'}})).data.code,c=await f.user('c@example.test');
  assert.equal((await f.call('/onboard',{token:c,data:{mode:'cashier',name:'Cashier',code:invite}})).status,201);
  const b=op('booking_create',{check_in:harareDate(),check_out:nextDate(harareDate(),1),guests:1,guest_name:'Fictional Guest',guest_email:'guest@example.test',guest_phone:'0000000',room_id:r.id});
  assert.equal((await f.call('/operations',{token:c,data:b})).status,200);
  const i=op('invoice_issue',{booking_request_id:b.id,customer:'',items:[],expected_total_cents:5000});
  assert.equal((await f.call('/operations',{token:c,data:i})).status,200);
  const base=(await f.call('/snapshot',{token:c,method:'GET'})).data;
  const event=op('receipt_record',{invoice_id:i.id,amount_cents:2000,method:'cash',payment_ref:''}),old=op('receipt_record',{...event.data,amount_cents:1000});
  const transport=async(path,{method='GET',token,data}={})=>{const res=await f.call(path,{method,token,data});if(res.status>=400)throw new ApiError(res.data.detail,res.status);return res.data};
  const interrupted=await syncQueue({base,queue:[event,old],token:c,persist:async()=>assert.fail('interrupted operation must remain queued'),fetcher:async(path,opts)=>{if(path==='/operations'){await transport(path,opts);throw Error('Lost acknowledgement')}return transport(path,opts)}});
  assert.deepEqual(interrupted.queue,[event,old]);
  const afterCommit=(await f.call('/snapshot',{token:a.token,method:'GET'})).data;
  assert.equal(afterCommit.receipts.length,1);assert.equal(afterCommit.invoices[0].paid_cents,2000);
  // Re-login with fresh authorization after 31 days. Never modify original capture timestamps.
  Date.now=()=>t0+31*86400000;
  const owner=(await f.call('/login',{data:{email:a.email,password:PASS}})).data.access_token;
  const cashier=(await f.call('/login',{data:{email:'c@example.test',password:PASS}})).data.access_token;
  const fresh={...op('receipt_record',{...event.data,amount_cents:1000}),captured_at:new Date(Date.now()).toISOString()};
  const future={...fresh,id:crypto.randomUUID(),captured_at:new Date(Date.now()+300001).toISOString()};
  assert.equal((await f.call('/operations',{token:cashier,data:future})).status,422);
  const saved=[];
  const late=await syncQueue({base,queue:[...interrupted.queue,fresh],token:cashier,fetcher:transport,persist:async(s,q)=>saved.push({s,q})});
  assert.deepEqual(late.queue,[old,fresh]);assert.equal(late.error.id,old.id);assert.equal(late.error.status,422);assert.equal(saved.length,1);
  assert.deepEqual(saved[0].q,[old,fresh]);assert.equal(saved[0].s.receipts.length,1);
  assert.equal((await f.call('/operations',{token:cashier,data:{...event,data:{...event.data,amount_cents:1999}}})).status,409);
  assert.equal((await f.call('/operations',{token:owner,data:event})).status,409);
  const final=(await f.call('/snapshot',{token:owner,method:'GET'})).data;
  assert.equal(final.receipts.length,1);assert.equal(final.invoices[0].paid_cents,2000);
  const db=f.env.DB.db;
  assert.equal(db.prepare('SELECT count(*) n FROM operations WHERE id IN (?,?)').get(old.id,fresh.id).n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM operations WHERE id=?').get(event.id).n,1);
  assert.equal((await f.call('/staff/revoke',{token:owner,data:{uid:base.actor.id}})).status,200);
  assert.equal((await f.call('/operations',{token:cashier,data:event})).status,403);
 }finally{Date.now=originalNow}
});
