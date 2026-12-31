import test from 'node:test';import assert from 'node:assert/strict';
import {applyLocal,op,report,demoSeed,harareDate,cents,replay} from '../src/domain.js';
import {newVault,saveVault,openVault,offlineValid,recoverVault,hasVault} from '../src/storage.js';
import {syncQueue} from '../src/api.js';
const s=demoSeed('owner'),b=s.bookings[0],stock=s.stock[0];
test('invoice stock deduction, rollback, replay and payment identity',()=>{
 const e=op('invoice_issue',{booking_request_id:b.request_id,customer:'',items:[{stock_id:stock.id,qty:2,unit_cents:stock.price_cents}],expected_total_cents:b.total_cents+2*stock.price_cents});
 const a=applyLocal(s,e,s.actor,false);assert.equal(a.stock[0].qty,46);assert.equal(s.stock[0].qty,48);
 assert.deepEqual(applyLocal(a,e),a);
 assert.throws(()=>applyLocal(s,{...e,data:{...e.data,expected_total_cents:1}}),/review/);
 const r=op('receipt_record',{invoice_id:e.id,amount_cents:2000,method:'cash',payment_ref:''});const p=applyLocal(a,r,a.actor,false);assert.equal(p.invoices[0].paid_cents,2000);assert.equal(applyLocal(p,r).receipts.length,1);
 assert.throws(()=>applyLocal(p,op('receipt_record',{...r.data,amount_cents:999999})),/exceeds/);
 assert.throws(()=>applyLocal(p,op('receipt_record',{...r.data,method:'mobile'})),/reference/);
 const q=op('receipt_record',{...r.data,amount_cents:a.invoices[0].total_cents-2000});const done=applyLocal(p,q,p.actor,false);
 assert.equal(done.bookings[0].payment_status,'paid');assert.equal(report(done,harareDate(),harareDate()).received,a.invoices[0].total_cents);
 assert.equal(applyLocal(done,op('fiscal_prepare',{invoice_id:e.id})).fiscal[0].state,'awaiting_test_device')
});
test('cashier role refuses owner writes; provisional receipt totals separate',()=>{
 const c=demoSeed('cashier');assert.throws(()=>applyLocal(c,op('room_add',{})),/Owner/);
 const inv=op('invoice_issue',{booking_request_id:c.bookings[0].request_id,customer:'',items:[],expected_total_cents:c.bookings[0].total_cents});
 const receipt=op('receipt_record',{invoice_id:inv.id,amount_cents:100,method:'cash',payment_ref:''});
 const a=replay(c,[inv,receipt]);assert.equal(a.state.receipts[0].pending,true);assert.equal(report(a.state,harareDate(),harareDate()).pending,100);assert.equal(report(a.state,harareDate(),harareDate()).received,0);
});
test('encrypted offline vault keeps account data and rejects password mismatch',async()=>{
 const map=new Map();const storage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const v=await newVault('staff@example.test','Testing-Secret-2026');const value={base:s,queue:[],lastAuthorizedAt:Date.now()};
 await saveVault(v,value,storage);assert.ok(![...map.values()][0].includes('Sample Guest'));assert.ok(![...map.values()][0].includes('Testing-Secret'));
 assert.deepEqual((await openVault('staff@example.test','Testing-Secret-2026',storage)).data,value);
 await assert.rejects(openVault('staff@example.test','wrong-password',storage),/Could not unlock/);assert.equal(await openVault('other@example.test','Testing-Secret-2026',storage),null);
 assert.equal(offlineValid(value),true);assert.equal(offlineValid(value,value.lastAuthorizedAt+86400001),false);
});
test('sync retries stable IDs after response loss, preserves queue on failure and removes only after snapshot persisted',async()=>{
 const event=op('stock_receive',{stock_id:stock.id,qty:1});const accepted=applyLocal(s,event,s.actor,false);let n=0;
 const fetcher=async(path,{data}={})=>{if(path==='/operations'){assert.equal(data.id,event.id);n++;return {ok:true}}throw Object.assign(Error('Network lost'),{status:0})};
 const persist=async()=>{throw Error('must not persist without snapshot')};
 const failed=await syncQueue({base:s,queue:[event],token:'test',fetcher,persist});assert.equal(failed.queue.length,1);
 const writes=[];const good=await syncQueue({base:s,queue:failed.queue,token:'test',fetcher:async(path,{data}={})=>{if(path==='/operations'){assert.equal(data.id,event.id);n++;return {ok:true}}return accepted},persist:async(base,q)=>writes.push([base,q])});
 assert.equal(n,2);assert.equal(good.queue.length,0);assert.equal(writes[0][0].stock[0].qty,49);
});
test('integer-safe amounts',()=>{assert.equal(cents('19.09'),1909);assert.throws(()=>cents('1.234'));assert.throws(()=>cents('-2'))});

test('same-name cashiers are reported independently and cashier demo receipts are scoped',()=>{
 const source=demoSeed('owner'),d=new Date().toISOString(),a={id:'x',invoice_id:'unallocated',cashier:'Alex',actor:'one',amount_cents:100,created_at:d},b={...a,id:'y',actor:'two',amount_cents:200};
 const state={...source,receipts:[a,b]},r=report(state,harareDate(),harareDate());assert.equal(r.byCashier.one.cents,100);assert.equal(r.byCashier.two.cents,200);
 assert.equal(report({...state,actor:{id:'one',role:'cashier'}},harareDate(),harareDate()).received,100);
});

test('existing encrypted pending queue rekeys only after old unlock plus matching authorized identity',async()=>{
 const map=new Map(),storage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const email='reset-fixture@example.test', old='Old-Fictional-Password123', next='New-Fictional-Password123';
 const base={...s,actor:{...s.actor,id:'fixture-owner',property_id:'fixture-hotel'}};
 const event=op('stock_receive',{stock_id:stock.id,qty:1});
 const original={demo:false,base,queue:[event],lastAuthorizedAt:1};
 const oldVault=await newVault(email,old);await saveVault(oldVault,original,storage);
 const bytes=map.get(oldVault.name);
 assert.equal(await hasVault(email,storage),true);
 await assert.rejects(recoverVault(email,'wrong-password',next,base,base.actor,storage),/Could not unlock/);
 assert.equal(map.get(oldVault.name),bytes);
 await assert.rejects(recoverVault(email,old,next,{...base,actor:{...base.actor,property_id:'other'}},base.actor,storage),/Account mismatch/);
 assert.equal(map.get(oldVault.name),bytes);
 // Failed local write leaves the old envelope intact.
 const fail={getItem:storage.getItem,setItem:()=>{throw Error('Storage full')}};
 await assert.rejects(recoverVault(email,old,next,base,base.actor,fail),/Storage full/);
 assert.equal(map.get(oldVault.name),bytes);
 const recovered=await recoverVault(email,old,next,base,base.actor,storage);
 assert.deepEqual(recovered.value.queue,[event]);assert.notEqual(map.get(oldVault.name),bytes);
 await assert.rejects(openVault(email,old,storage),/Could not unlock/);
 assert.deepEqual((await openVault(email,next,storage)).data.queue,[event]);
});

test('mixed-invoice collection reports separate tender, cashier and Harare capture date without double-counting pending receipts',()=>{
 const room={id:'fixture-room',number:'101',name:'Suite'};
 const owner={id:'owner-fixture',role:'owner'};
 const state={actor:owner,rooms:[room],bookings:[{request_id:'stay',room_id:room.id,room_name:'Suite'}],
  invoices:[{id:'mixed',booking_request_id:'stay',total_cents:12000,paid_cents:12000},{id:'retail',total_cents:1500,paid_cents:1500}],stock:[],
  receipts:[
   {id:'a',invoice_id:'mixed',amount_cents:6000,method:'cash',cashier:'Reception A',actor:'a',captured_at:'2026-12-30T21:55:00.000Z',created_at:'2026-12-31T01:00:00.000Z'},
   {id:'b',invoice_id:'mixed',amount_cents:6000,method:'card',cashier:'Reception B',actor:'b',captured_at:'2026-12-30T22:05:00.000Z',created_at:'2026-12-31T01:00:00.000Z'},
   {id:'c',invoice_id:'retail',amount_cents:500,method:'mobile',cashier:'Reception B',actor:'b',captured_at:'2026-12-30T22:06:00.000Z',pending:true},
   {id:'d',invoice_id:'retail',amount_cents:1000,method:'bank',cashier:'Reception B',actor:'b',captured_at:'2026-12-30T22:07:00.000Z'},
  ]};
 const day1=report(state,'2026-12-30','2026-12-30'),day2=report(state,'2026-12-31','2026-12-31'),all=report(state,'2026-12-30','2026-12-31');
 assert.equal(day1.received,6000); assert.equal(day2.received,7000);assert.equal(day2.pending,500);
 assert.equal(all.received,13000);assert.deepEqual(all.byTender,{cash:6000,card:6000,bank:1000});
 assert.deepEqual(all.byRoom,{'101 · Suite':12000,'Retail / services':1000});
 assert.equal(all.byCashier.a.cents,6000);assert.deepEqual(all.byCashier.b.byTender,{card:6000,bank:1000});
 assert.equal(Object.values(all.byTender).reduce((a,b)=>a+b,0),all.received);
 const cashier=report({...state,actor:{id:'b',role:'cashier'}},'2026-12-30','2026-12-31');
 assert.equal(cashier.received,7000);assert.equal(cashier.pending,500);assert.deepEqual(cashier.byTender,{card:6000,bank:1000});
});
