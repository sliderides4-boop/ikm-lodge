import {applyLocal,empty} from '../mobile/src/domain.js';
const enc=new TextEncoder(), now=()=>Date.now(), SESSION_MS=60*60*1000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validEmail=v=>typeof v==='string'&&v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const trim=(v,n)=>typeof v==='string'&&v.trim().length>=2&&v.trim().length<=n?v.trim():null;
class HttpError extends Error{constructor(status,message){super(message);this.status=status}}
const require=(value,status,message)=>{if(!value)throw new HttpError(status,message);return value};
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const bind=(db,q,...args)=>db.prepare(q).bind(...args);
const first=(db,q,...args)=>bind(db,q,...args).first();
const run=(db,q,...args)=>bind(db,q,...args).run();
const changes=r=>r.meta?.changes||0;
function response(body,status=200,origin){const h={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};if(origin){h['Access-Control-Allow-Origin']=origin;h.Vary='Origin';h['Access-Control-Allow-Headers']='Authorization, Content-Type';h['Access-Control-Allow-Methods']='GET, POST, OPTIONS'}return new Response(JSON.stringify(body),{status,headers:h})}
async function body(req){require(req.headers.get('Content-Type')?.includes('application/json'),415,'JSON required');const size=Number(req.headers.get('Content-Length')||0);require(size<=16000,413,'Request too large');const reader=req.body?.getReader();require(reader,400,'Request body required');const chunks=[];let total=0;while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>16000){await reader.cancel();throw new HttpError(413,'Request too large')}chunks.push(value)}const bytes=new Uint8Array(total);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength}const s=new TextDecoder().decode(bytes);let v;try{v=JSON.parse(s)}catch{throw new HttpError(400,'Invalid JSON')}require(v&&typeof v==='object'&&!Array.isArray(v),400,'Invalid request');return v}
function credentials(d){const email=typeof d.email==='string'?d.email.trim().toLowerCase():'';require(validEmail(email)&&typeof d.password==='string'&&d.password.length>=8&&d.password.length<=128,400,'Enter a valid email and password (8–128 characters)');return {email,password:d.password}}
// Retain the existing single-email pilot; a second, configured owner email
// activates the private two-role trial. Configuration errors fail closed.
function pilotRole(env,email){
 const cashier=env.PILOT_ALLOWED_EMAIL,owner=env.PILOT_OWNER_EMAIL;
 if(owner){
  require(validEmail(owner)&&validEmail(cashier)&&owner!==cashier,503,'Pilot account configuration invalid');
  require(email===owner||email===cashier,403,'Account access is limited during the pilot');
  return email===owner?'owner':'cashier';
 }
 if(cashier)require(email===cashier,403,'Account access is limited during the pilot');
 return null;
}
function named(d){return require(trim(d.name,100),400,'Enter a valid display name')}
function authError(){return new HttpError(401,'Unable to sign in with those credentials')}
class ProviderError extends HttpError{constructor(status,message,code){super(status,message);this.code=code}}
const credentialCodes=new Set(['INVALID_LOGIN_CREDENTIALS','EMAIL_NOT_FOUND','INVALID_PASSWORD','USER_DISABLED','INVALID_ID_TOKEN','TOKEN_EXPIRED','USER_NOT_FOUND']);
const inputCodes=new Set(['INVALID_EMAIL','WEAK_PASSWORD','PASSWORD_DOES_NOT_MEET_REQUIREMENTS']);
const providerUnavailable=()=>new ProviderError(503,'Authentication temporarily unavailable','UNAVAILABLE');
export function firebaseProvider(env,fetcher=fetch){
 const call=async(action,payload)=>{
  require(env.FIREBASE_API_KEY,503,'Authentication is not configured');
  let r,data;
  try{r=await fetcher('https://identitytoolkit.googleapis.com/v1/accounts:'+action+'?key='+encodeURIComponent(env.FIREBASE_API_KEY),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(15000)});data=await r.json()}catch{throw providerUnavailable()}
  if(!r.ok){
   const code=typeof data?.error?.message==='string'?data.error.message.split(/[:\s]/,1)[0]:'';
   if(r.status===429||code==='TOO_MANY_ATTEMPTS_TRY_LATER'||code==='TOO_MANY_ATTEMPTS')throw new ProviderError(429,'Too many attempts. Try again later.','THROTTLED');
   if(r.status>=500)throw providerUnavailable();
   if(action==='signUp'&&code==='EMAIL_EXISTS')throw new ProviderError(409,'Unable to create account','EMAIL_EXISTS');
   if(action==='sendOobCode'&&payload.requestType==='PASSWORD_RESET'&&code==='EMAIL_NOT_FOUND')throw new ProviderError(404,'Unable to reset account','EMAIL_NOT_FOUND');
   if((action==='signInWithPassword'||action==='lookup')&&credentialCodes.has(code))throw new ProviderError(401,'Unable to sign in with those credentials',code);
   if(inputCodes.has(code))throw new ProviderError(400,'Enter a valid email and password meeting the password requirements','INVALID_INPUT');
   throw providerUnavailable();
  }
  if(!data||typeof data!=='object'||Array.isArray(data))throw providerUnavailable();
  return data;
 };
 const idToken=s=>require(typeof s.idToken==='string'&&s.idToken.length>0,503,'Authentication temporarily unavailable')&&s.idToken;
 return {async register(email,password){let data;try{data=await call('signUp',{email,password,returnSecureToken:true})}catch(e){if(e instanceof ProviderError&&e.code==='EMAIL_EXISTS')return;throw e}await call('sendOobCode',{requestType:'VERIFY_EMAIL',idToken:idToken(data)})},
 async login(email,password){const s=await call('signInWithPassword',{email,password,returnSecureToken:true});const x=await call('lookup',{idToken:idToken(s)});const u=x.users?.[0];require(u?.localId===s.localId&&u.email?.toLowerCase()===email&&!u.disabled,401,'Unable to sign in');require(u.emailVerified===true,403,'Verify your email, then sign in again. Use Resend verification if needed.');return {uid:u.localId,email:u.email.toLowerCase()}},
 async resend(email,password){const s=await call('signInWithPassword',{email,password,returnSecureToken:true});await call('sendOobCode',{requestType:'VERIFY_EMAIL',idToken:idToken(s)})},
 async reset(email){try{await call('sendOobCode',{requestType:'PASSWORD_RESET',email})}catch(e){if(!(e instanceof ProviderError&&e.code==='EMAIL_NOT_FOUND'))throw e}}};
}
async function rateLimit(db,env,req,email,path){
 require(env.RATE_LIMIT_SALT&&env.RATE_LIMIT_SALT.length>=32,503,'Security configuration incomplete');
 const window=Math.floor(now()/900000),ip=req.headers.get('CF-Connecting-IP')||'local';
 const keys=await Promise.all([sha(env.RATE_LIMIT_SALT+'|'+path+'|ip|'+ip),sha(env.RATE_LIMIT_SALT+'|'+path+'|email|'+email)]);
 const out=await db.batch(keys.map(k=>bind(db,'INSERT INTO auth_attempts(key,window,count) VALUES(?,?,1) ON CONFLICT(key,window) DO UPDATE SET count=count+1 RETURNING count',k,window)));
 require(out[0].results[0].count<=40&&out[1].results[0].count<=(path==='/login'?10:4),429,'Too many attempts. Try again later.');
}
async function actor(db,identity){const m=await first(db,'SELECT m.*,p.name property_name FROM members m JOIN properties p ON p.id=m.property_id WHERE m.uid=?',identity.uid);if(m){require(m.active===1&&m.email===identity.email,403,'Account membership unavailable');return {id:m.uid,name:m.name,role:m.role,property_id:m.property_id,property_name:m.property_name,email:m.email}}return null}
async function identity(req,db){let raw=req.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];require(raw,401,'Sign in required');const hash=await sha(raw);const session=await first(db,'SELECT uid,email,expires_at FROM sessions WHERE hash=? AND expires_at>?',hash,now());require(session,401,'Session expired. Sign in again.');return {...session,hash}}
const requireActor=async(db,i)=>require(await actor(db,i),403,'Create or join a property first');
function snapshot(p,a){const s=JSON.parse(p.state);s.actor={id:a.id,name:a.name,role:a.role,property_id:a.property_id,property_name:a.property_name};if(a.role==='cashier'){s.receipts=s.receipts.filter(r=>r.actor===a.id);s.fiscal=[]}return s}
const blank=()=>JSON.stringify(empty(null));
const canon=o=>o===null||typeof o!=='object'?JSON.stringify(o):Array.isArray(o)?'['+o.map(canon).join(',')+']':'{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+canon(o[k])).join(',')+'}';
const fields={
 room_add:['number','name','description','beds','kind','capacity','rate_cents','active'],
 booking_create:['check_in','check_out','guests','guest_name','guest_email','guest_phone','room_id'],
 booking_status:['booking_request_id','status'],stock_add:['sku','name','min_qty','price_cents'],
 stock_receive:['stock_id','qty'],stock_consume:['stock_id','qty'],invoice_issue:['booking_request_id','customer','items','expected_total_cents'],
 receipt_record:['invoice_id','amount_cents','method','payment_ref'],fiscal_prepare:['invoice_id']};
function sanitize(e){require(typeof e.id==='string'&&uuid.test(e.id)&&Object.hasOwn(fields,e.kind)&&e.data&&typeof e.data==='object'&&!Array.isArray(e.data),400,'Invalid operation');require(typeof e.captured_at==='string'&&e.captured_at.length===24&&Number.isFinite(Date.parse(e.captured_at)),422,'Captured time outside allowed review window');const data={};for(const k of fields[e.kind])if(Object.hasOwn(e.data,k))data[k]=e.data[k];require(JSON.stringify(data).length<14000,413,'Operation too large');if(e.kind==='invoice_issue'){require(Array.isArray(data.items)&&data.items.length<=30,422,'Invalid invoice lines');data.items=data.items.map(x=>{require(x&&typeof x==='object',422,'Invalid invoice line');return {stock_id:x.stock_id,qty:x.qty,unit_cents:x.unit_cents}})}if(e.kind==='receipt_record')require(typeof(data.payment_ref??'')==='string'&&(data.payment_ref??'').length<=100,422,'Payment reference too long');if(e.kind==='booking_create')require(typeof data.guest_email==='string'&&data.guest_email.length<=254,422,'Invalid guest email');return {id:e.id,kind:e.kind,data,captured_at:e.captured_at}}
async function submit(db,a,raw){const e=sanitize(raw),hash=await sha(canon(e)),existing=()=>first(db,'SELECT uid,payload_hash FROM operations WHERE property_id=? AND id=?',a.property_id,e.id);const checkPrior=prev=>{require(prev.uid===a.id&&prev.payload_hash===hash,409,'Operation identity conflict');return {ok:true,replayed:true}};
 let prev=await existing();if(prev)return checkPrior(prev);
 // A committed operation with the same actor and canonical payload remains
 // idempotent after the capture window. Apply freshness only to new work.
 const captured=Date.parse(e.captured_at),requestedAt=now();
 require(captured>=requestedAt-30*86400000&&captured<=requestedAt+300000,422,'Captured time outside allowed review window');
 for(let i=0;i<3;i++){const p=await first(db,'SELECT state,revision FROM properties WHERE id=?',a.property_id);require(p,404,'Property missing');let out;try{const source=JSON.parse(p.state);out=applyLocal(source,e,a,false);if(e.kind==='booking_create'){const b=out.bookings.find(r=>r.id===e.id);b.guest_email=e.data.guest_email;b.guest_phone=e.data.guest_phone;}if(e.kind==='receipt_record'){const receipt=out.receipts.find(r=>r.id===e.id);receipt.created_at=new Date().toISOString();}out.actor=null}catch(err){throw new HttpError(422,err.message)}
 // Pilot retains entire state with bounded storage; no silent truncation or lost audit records.
 const data=JSON.stringify(out);require(enc.encode(data).length<=500000,422,'Pilot data limit reached; contact administrator before recording more');
 try{await run(db,'INSERT INTO operations(property_id,id,uid,base_revision,kind,payload_hash,captured_at,recorded_at,next_state) VALUES(?,?,?,?,?,?,?,?,?)',a.property_id,e.id,a.id,p.revision,e.kind,hash,e.captured_at,new Date().toISOString(),data);return {ok:true,replayed:false}}
 catch(err){prev=await existing();if(prev)return checkPrior(prev);if(!String(err).includes('STALE_OR_UNAUTHORIZED'))throw err;await requireActor(db,{uid:a.id,email:a.email})}}
 throw new HttpError(409,'Another device updated this property; retry sync')
}
export function createHandler({providerFactory=firebaseProvider}={}){return async(req,env)=>{const url=new URL(req.url),path=url.pathname.replace(/^\/api\/mobile/,'');const requestOrigin=req.headers.get('Origin');const allow=requestOrigin&&[env.APP_ORIGIN,'https://localhost'].includes(requestOrigin)?requestOrigin:null;
 if(requestOrigin&&!allow)return response({detail:'Origin rejected'},403);
 try{
 if(req.method==='OPTIONS'){require(allow,403,'Origin rejected');return response({},200,allow)}
 require(url.pathname.startsWith('/api/mobile/'),404,'Not found');const db=env.DB;
 if(path==='/health'&&req.method==='GET')return response({protocol:'hospitality-cloud-v1',enabled:!!env.FIREBASE_API_KEY&&!!env.RATE_LIMIT_SALT&&env.ACCOUNTS_ENABLED==='true',fiscal_live:false},200,allow);
 require(env.ACCOUNTS_ENABLED==='true'&&env.FIREBASE_API_KEY&&env.RATE_LIMIT_SALT,503,'Cloud account setup is not enabled');
 const provider=providerFactory(env);
 if(req.method==='POST'&&['/register','/login','/resend','/reset'].includes(path)){
  const d=await body(req);
  if(path==='/reset'){const mail=typeof d.email==='string'?d.email.trim().toLowerCase():'';require(validEmail(mail),400,'Enter a valid email');pilotRole(env,mail);await rateLimit(db,env,req,mail,path);await provider.reset(mail);return response({ok:true,message:'If the account exists, check your email.'},200,allow)}
  const {email,password}=credentials(d);pilotRole(env,email);await rateLimit(db,env,req,email,path);
  if(path==='/register'){await provider.register(email,password);return response({ok:true,message:'Check your email for verification, then sign in.'},202,allow)}
  if(path==='/resend'){await provider.resend(email,password);return response({ok:true,message:'Check your inbox for a verification email.'},200,allow)}
  const id=await provider.login(email,password);require(typeof id.uid==='string'&&id.uid.length<=128&&id.email===email,401,'Invalid identity');
  const a=await actor(db,id),raw=token();await db.batch([bind(db,'DELETE FROM sessions WHERE expires_at<=?',now()),bind(db,'DELETE FROM auth_attempts WHERE window<?',Math.floor(now()/900000)-8),bind(db,'INSERT INTO sessions(hash,uid,email,expires_at) VALUES(?,?,?,?)',await sha(raw),id.uid,id.email,now()+SESSION_MS)]);
  return response({access_token:raw,actor:a,setup_required:!a,expires_in:3600},200,allow);
 }
 const id=await identity(req,db);
 if(path==='/logout'&&req.method==='POST'){await run(db,'DELETE FROM sessions WHERE hash=?',id.hash);return response({ok:true},200,allow)}
 const assignedRole=pilotRole(env,id.email);
 if(path==='/onboard'&&req.method==='POST'){
  const d=await body(req);const a=await actor(db,id);if(a){require(!assignedRole||a.role===assignedRole,403,'Pilot role mismatch');return response({actor:a},200,allow)}
  require(!assignedRole||d.mode===assignedRole,403,'Use the role assigned for this private pilot');
  const name=named(d);
  if(d.mode==='owner'){
   const property=require(trim(d.property,120),400,'Enter your property name'),pid=crypto.randomUUID();
   try{await db.batch([bind(db,'INSERT INTO properties(id,name,state,created_at) VALUES(?,?,?,?)',pid,property,blank(),now()),bind(db,"INSERT INTO members(uid,email,property_id,name,role) VALUES(?,?,?,?,'owner')",id.uid,id.email,pid,name)])}catch(e){const existing=await actor(db,id);if(!existing)throw e}
  }else if(d.mode==='cashier'){
   require(typeof d.code==='string'&&/^[0-9a-f]{64}$/i.test(d.code.trim()),400,'Enter the owner invitation code');const hash=await sha(d.code.trim().toLowerCase());
   // Single transaction: insert membership only from a current, email-bound invitation, then consume it.
   const result=await db.batch([bind(db,"INSERT INTO members(uid,email,property_id,name,role) SELECT ?,?,i.property_id,?,'cashier' FROM invites i JOIN members m ON m.uid=i.created_by AND m.active=1 AND m.role='owner' WHERE i.hash=? AND i.email=? AND i.expires_at>? AND i.redeemed_by IS NULL",id.uid,id.email,name,hash,id.email,now()),bind(db,'UPDATE invites SET redeemed_by=? WHERE hash=? AND email=? AND redeemed_by IS NULL AND EXISTS(SELECT 1 FROM members WHERE uid=? AND property_id=invites.property_id AND role=\'cashier\')',id.uid,hash,id.email,id.uid)]);
   require(changes(result[0])===1,403,'Invitation invalid, expired or for another email')
  }else throw new HttpError(400,'Choose create property or join as receptionist');
  return response({actor:await requireActor(db,id)},201,allow)
 }
 const a=await requireActor(db,id);
 require(!assignedRole||a.role===assignedRole,403,'Pilot role mismatch');
 if(path==='/invite'&&req.method==='POST'){
  require(a.role==='owner',403,'Owner permission required');const d=await body(req),email=typeof d.email==='string'?d.email.trim().toLowerCase():'';require(validEmail(email)&&email!==a.email,400,'Enter receptionist email');if(env.PILOT_OWNER_EMAIL)require(pilotRole(env,email)==='cashier',403,'Invite the approved pilot receptionist');const raw=token();await run(db,'INSERT INTO invites(hash,property_id,email,expires_at,created_by) VALUES(?,?,?,?,?)',await sha(raw),a.property_id,email,now()+86400000,a.id);return response({code:raw,expires_at:now()+86400000},201,allow)
 }
 if(path==='/staff'&&req.method==='GET'){require(a.role==='owner',403,'Owner permission required');const r=await bind(db,'SELECT uid,name,email,role,active FROM members WHERE property_id=? ORDER BY role DESC,name',a.property_id).all();return response({members:r.results},200,allow)}
 if(path==='/staff/revoke'&&req.method==='POST'){require(a.role==='owner',403,'Owner permission required');const d=await body(req);require(typeof d.uid==='string'&&d.uid.length<=128,400,'Invalid staff');const result=await run(db,"UPDATE members SET active=0 WHERE uid=? AND property_id=? AND role='cashier' AND active=1",d.uid,a.property_id);require(changes(result),404,'Active receptionist not found');return response({ok:true},200,allow)}
 if(path==='/snapshot'&&req.method==='GET'){const p=await first(db,'SELECT state FROM properties WHERE id=?',a.property_id);return response(snapshot(p,a),200,allow)}
 if(path==='/operations'&&req.method==='POST')return response(await submit(db,a,await body(req)),200,allow)
 if(path==='/fiscal/test-status'||path==='/fiscal/status'){require(a.role==='owner',403,'Owner permission required');throw new HttpError(503,'Dedicated ZIMRA test device not configured; live fiscalization disabled')}
 throw new HttpError(404,'Not found')
 }catch(e){return response({detail:e instanceof HttpError?e.message:'Service temporarily unavailable'},e.status||500,allow)}
}}
export default {fetch:createHandler()};
