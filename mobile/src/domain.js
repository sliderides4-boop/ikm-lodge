const OWNER_ONLY=new Set(['room_add','stock_add','stock_receive','fiscal_prepare']);
export const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
export function cents(v){if(!/^\d{1,8}(?:\.\d{1,2})?$/.test(String(v).trim()))throw Error('Enter a valid amount in USD'); const [a,b='']=String(v).trim().split('.');return Number(a)*100+Number(b.padEnd(2,'0'))}
export const harareDate=(value=new Date())=>new Date(new Date(value).getTime()+2*3600000).toISOString().slice(0,10);
export const nextDate=(date,n)=>new Date(Date.parse(date+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
export const dayCount=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
export const ref=(kind,id)=>kind+'-'+id.toUpperCase();
export const shortRef=(kind,id)=>kind+'-'+id.slice(0,8).toUpperCase();
const check=(v,msg)=>{if(!v)throw Error(msg)};
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const nonempty=(v,max=100)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max;
const isDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString().slice(0,10)===v;
export function empty(actor){return {actor,rooms:[],bookings:[],stock:[],invoices:[],receipts:[],fiscal:[],applied_ids:[]}}
export function demoSeed(role='owner'){
 const actor=role==='owner'?{id:'demo-owner',name:'Owner',role}:{id:'demo-cashier',name:'Reception',role};
 const rooms=[['101','Garden Suite','Suite',8900],['102','Courtyard Room','Standard',6500],['103','Executive Suite','Deluxe',12500],['104','Family Retreat','Family',10500],['105','Poolside Room','Standard',7500],['106','Terrace Suite','Suite',9500]].map(([number,name,kind,rate_cents],i)=>({id:'demo-room-'+i,number,name,kind,capacity:i===3?4:2,rate_cents,active:true}));
 const d=harareDate(), tomorrow=nextDate(d,1);
 return {...empty(actor),rooms,bookings:[{id:'demo-stay-1',request_id:'demo-stay-1',reference:'DEMO-1001',room_id:rooms[0].id,room_name:rooms[0].name,guest_name:'Sample Guest',check_in:d,check_out:tomorrow,status:'checked_in',payment_status:'unpaid',total_cents:8900},{id:'demo-stay-2',request_id:'demo-stay-2',reference:'DEMO-1002',room_id:rooms[2].id,room_name:rooms[2].name,guest_name:'Example Visitor',check_in:d,check_out:nextDate(d,2),status:'confirmed',payment_status:'unpaid',total_cents:25000}],stock:[{id:'demo-stock-1',sku:'WATER',name:'Bottled water',qty:48,min_qty:12,price_cents:150},{id:'demo-stock-2',sku:'SOAP',name:'Guest soap',qty:8,min_qty:10,price_cents:100},{id:'demo-stock-3',sku:'DRINK',name:'Soft drinks',qty:24,min_qty:8,price_cents:250}]};
}
export const op=(kind,data)=>({id:crypto.randomUUID(),kind,data,captured_at:new Date().toISOString()});
export function available(s,from,to,guests=1){return s.rooms.filter(r=>r.active&&r.capacity>=guests&&!s.bookings.some(b=>b.room_id===r.id&&['confirmed','checked_in'].includes(b.status)&&b.check_in<to&&b.check_out>from))}
export function applyLocal(source,event,actor=source.actor,pending=true){
 const s=structuredClone(source),p=event.data,id=event.id,kind=event.kind,ts=event.captured_at;
 if((s.applied_ids||[]).includes(id))return s;
 check(actor?.role==='owner'||actor?.role==='cashier','Staff access required');
 check(!OWNER_ONLY.has(kind)||actor.role==='owner','Owner permission required');
 const need=(list,key,value,msg)=>{const found=list.find(x=>x[key]===value);check(found,msg);return found};
 const stamp={actor:actor.id,cashier:actor.name,created_at:ts,pending};
 if(kind==='room_add'){
  check(nonempty(p.number,18)&&nonempty(p.name,80)&&nonempty(p.description,900)&&nonempty(p.beds,80)&&['Standard','Deluxe','Suite','Family'].includes(p.kind)&&integer(p.capacity,1,12)&&integer(p.rate_cents,100,1000000)&&typeof p.active==='boolean','Check room details');
  check(!s.rooms.some(r=>r.number===p.number),'Room number already exists');s.rooms.push({...p,id,pending});
 }else if(kind==='booking_create'){
  check(isDate(p.check_in)&&isDate(p.check_out)&&p.check_in>=harareDate(ts)&&integer(dayCount(p.check_in,p.check_out),1,60)&&integer(p.guests,1,12)&&nonempty(p.guest_name)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.guest_email)&&nonempty(p.guest_phone,40)&&p.guest_phone.length>=7,'Check booking details');
  const r=need(available(s,p.check_in,p.check_out,p.guests),'id',p.room_id,'Room unavailable for these dates');
  s.bookings.push({id,request_id:id,reference:shortRef('LOCAL',id),room_id:r.id,room_name:r.name,guest_name:p.guest_name,check_in:p.check_in,check_out:p.check_out,status:'confirmed',payment_status:'unpaid',total_cents:r.rate_cents*dayCount(p.check_in,p.check_out),pending});
 }else if(kind==='booking_status'){
  const b=need(s.bookings,'request_id',p.booking_request_id,'Booking missing');
  check(({confirmed:['checked_in','cancelled'],checked_in:['checked_out']})[b.status]?.includes(p.status),'Invalid booking transition');
  check(p.status!=='checked_in'||b.check_in<=harareDate(ts),'Too early to check in');
  check(p.status!=='cancelled'||!s.invoices.some(i=>i.booking_request_id===b.request_id),'An invoice has been issued; contact owner');
  b.status=p.status;b.pending=pending;
 }else if(kind==='stock_add'){
  check(nonempty(p.sku,40)&&nonempty(p.name)&&integer(p.min_qty,0,1000000)&&integer(p.price_cents,1,10000000),'Check stock details');
  const sku=p.sku.trim().toUpperCase();check(!s.stock.some(x=>x.sku===sku),'SKU already exists');
  s.stock.push({...p,sku,id,qty:0,pending});
 }else if(kind==='stock_receive'||kind==='stock_consume'){
  const st=need(s.stock,'id',p.stock_id,'Stock item missing');check(integer(p.qty,1,1000000),'Enter a valid whole quantity');
  const q=st.qty+(kind==='stock_receive'?p.qty:-p.qty);check(integer(q,0,1000000),'Insufficient stock or stock limit exceeded');st.qty=q;st.pending=pending;
 }else if(kind==='invoice_issue'){
  const lines=[];let total=0,customer=p.customer;
  if(p.booking_request_id){
   const b=need(s.bookings,'request_id',p.booking_request_id,'Booking missing');
   check(b.status!=='cancelled'&&b.payment_status==='unpaid','Booking cancelled or legacy payment already recorded');
   check(!s.invoices.some(i=>i.booking_request_id===b.request_id),'Invoice already exists');
   lines.push({description:b.room_name+' accommodation',qty:1,unit_cents:b.total_cents,total_cents:b.total_cents});
   total+=b.total_cents;customer=b.guest_name;
  }
  check(Array.isArray(p.items)&&p.items.length<=30&&new Set(p.items.map(x=>x.stock_id)).size===p.items.length,'Invalid invoice items');
  for(const item of p.items){
   const st=need(s.stock,'id',item.stock_id,'Stock item missing');check(integer(item.qty,1,10000)&&st.qty>=item.qty&&st.price_cents===item.unit_cents,'Stock or price changed; review invoice');
   st.qty-=item.qty;st.pending=pending;const line=item.qty*st.price_cents;total+=line;
   lines.push({description:st.name,stock_id:st.id,qty:item.qty,unit_cents:st.price_cents,total_cents:line})
  }
  check(nonempty(customer)&&integer(total,1,1000000000)&&p.expected_total_cents===total,'Enter customer and review invoice total');
  s.invoices.unshift({id,booking_request_id:p.booking_request_id||null,customer,lines,total_cents:total,paid_cents:0,currency:'USD',...stamp});
 }else if(kind==='receipt_record'){
  const i=need(s.invoices,'id',p.invoice_id,'Invoice missing');
  check(integer(p.amount_cents,1,i.total_cents-i.paid_cents),'Payment exceeds outstanding balance');
  check(['cash','card','mobile','bank'].includes(p.method)&&(p.method==='cash'||nonempty(p.payment_ref)),'Enter payment method and reference');
  s.receipts.unshift({id,invoice_id:i.id,amount_cents:p.amount_cents,method:p.method,payment_ref:p.payment_ref||'',captured_at:ts,...stamp});
  i.paid_cents+=p.amount_cents;i.pending=pending;
  if(i.booking_request_id&&i.total_cents===i.paid_cents){const b=s.bookings.find(b=>b.request_id===i.booking_request_id);if(b){b.payment_status='paid';b.pending=pending}}
 }else if(kind==='fiscal_prepare'){
  const i=need(s.invoices,'id',p.invoice_id,'Invoice missing');
  check(i.paid_cents===i.total_cents&&!s.fiscal.some(x=>x.invoice_id===i.id),'Fully paid, unprepared invoice required');
  s.fiscal.push({invoice_id:i.id,prepared_by:actor.id,prepared_at:ts,state:'awaiting_test_device',pending});
 }else throw Error('Unknown operation');
 s.applied_ids=[...(s.applied_ids||[]),id];return s;
}
export function replay(base,queue){let state=structuredClone(base);let conflict=null;for(const event of queue){try{state=applyLocal(state,event,base.actor)}catch(e){conflict={id:event.id,reason:e.message};break}}return {state,conflict}}
export function report(state,from,to){
 const receipts=state.receipts.filter(r=>{const d=harareDate(r.captured_at||r.created_at);return d>=from&&d<=to&&(state.actor.role==='owner'||r.actor===state.actor.id)});
 const byCashier={},byRoom={},byTender={};let received=0,pending=0;
 for(const r of receipts){if(r.pending){pending+=r.amount_cents;continue}received+=r.amount_cents;const tender=['cash','card','mobile','bank'].includes(r.method)?r.method:'other';byTender[tender]=(byTender[tender]||0)+r.amount_cents;byCashier[r.actor]??={name:r.cashier,cents:0,count:0,byTender:{}};byCashier[r.actor].cents+=r.amount_cents;byCashier[r.actor].count++;byCashier[r.actor].byTender[tender]=(byCashier[r.actor].byTender[tender]||0)+r.amount_cents;const i=state.invoices.find(i=>i.id===r.invoice_id),b=state.bookings.find(b=>b.request_id===i?.booking_request_id);const room=b&&state.rooms.find(room=>room.id===b.room_id);const label=b?(room?room.number+' · '+room.name:b.room_name+' · '+b.room_id.slice(0,8)):'Retail / services';byRoom[label]=(byRoom[label]||0)+r.amount_cents}
 const outstanding=state.invoices.reduce((n,i)=>n+i.total_cents-i.paid_cents,0);
 return {received,pending,byCashier,byRoom,byTender,outstanding,low:state.stock.filter(s=>s.qty<=s.min_qty),occupancy:state.rooms.filter(r=>state.bookings.some(b=>b.room_id===r.id&&b.status==='checked_in')).length};
}
