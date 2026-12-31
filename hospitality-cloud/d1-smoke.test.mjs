import test from 'node:test';import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';import {build} from 'esbuild';import {readFile} from 'node:fs/promises';
import {harareDate,nextDate,op} from '../mobile/src/domain.js';
test('real local D1 runtime schema, property isolation and concurrent ledger CAS',async()=>{
 const bundled=await build({stdin:{contents:"export {default} from './worker.mjs'",resolveDir:process.cwd()},bundle:true,format:'esm',platform:'browser',write:false});
 const script=bundled.outputFiles[0].text;
 const identities=new Map();const providerFetch=async(req)=>{const url=new URL(req.url),data=await req.json(),action=url.pathname.split(':').at(-1);let result;
 if(action==='signUp'){const id=crypto.randomUUID();identities.set(data.email,{id,password:data.password});result={idToken:id,localId:id}}
 else if(action==='signInWithPassword'){const user=identities.get(data.email);if(!user||user.password!==data.password)return new Response(JSON.stringify({error:{message:'INVALID_LOGIN_CREDENTIALS'}}),{status:400});result={idToken:user.id,localId:user.id}}
 else if(action==='lookup'){const pair=[...identities].find(([,v])=>v.id===data.idToken);result={users:[{localId:pair[1].id,email:pair[0],emailVerified:true}]}}
 else result={};return new Response(JSON.stringify(result),{status:200,headers:{'content-type':'application/json'}})};
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script,compatibilityDate:'2026-12-31',d1Databases:{DB:'hospitality-fictional'},bindings:{FIREBASE_API_KEY:'fictional',RATE_LIMIT_SALT:'fictional-test-salt-never-for-deploy-123',ACCOUNTS_ENABLED:'true'},outboundService:providerFetch}));
 try{
 const db=await mf.getD1Database('DB');const schema=await readFile(new URL('./schema.sql',import.meta.url),'utf8');
 const statements=[];let chunk='';for(const line of schema.split('\n')){chunk+=line+'\n';const isTrigger=chunk.trimStart().startsWith('CREATE TRIGGER');if(isTrigger?line.trim()==='END;':line.trim().endsWith(';')){statements.push(chunk.trim());chunk=''}}
 for(const stmt of statements)if(!stmt.startsWith('PRAGMA'))await db.prepare(stmt).run();
 const call=async(path,data,token,method='POST')=>{const r=await mf.dispatchFetch('https://hospitality.test/api/mobile'+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},...(method==='POST'?{body:JSON.stringify(data||{})}:{})});return {status:r.status,data:await r.json()}};
 const pass='Fictional-Password123';const create=async(email,property)=>{assert.equal((await call('/register',{email,password:pass})).status,202);const l=await call('/login',{email,password:pass});assert.equal(l.status,200,JSON.stringify(l));const token=l.data.access_token;assert.equal((await call('/onboard',{name:'Test Owner',mode:'owner',property},token)).status,201);return token};
 const a=await create('owner-a@example.test','Property A'),b=await create('owner-b@example.test','Property B');
 const event=n=>op('room_add',{number:n,name:'Suite',description:'Fictional',beds:'Queen',kind:'Suite',capacity:2,rate_cents:5000,active:true});
 const same=event('101');const results=await Promise.all([call('/operations',same,a),call('/operations',same,a)]);assert.ok(results.every(x=>x.status===200),JSON.stringify(results));const state=await call('/snapshot',null,a,'GET');assert.equal(state.data.rooms.length,1);
 const different=await call('/snapshot',null,b,'GET');assert.equal(different.data.rooms.length,0);
 const data={check_in:harareDate(),check_out:nextDate(harareDate(),1),guests:1,guest_name:'Fictional Guest',guest_email:'guest@example.test',guest_phone:'0000000',room_id:same.id};
 const competing=await Promise.all([call('/operations',op('booking_create',data),a),call('/operations',op('booking_create',data),a)]);assert.deepEqual(competing.map(x=>x.status).sort(),[200,422]);assert.equal((await call('/snapshot',null,a,'GET')).data.bookings.length,1);
 }finally{await mf.dispose()}
});
