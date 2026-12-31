import {Capacitor,CapacitorHttp} from '@capacitor/core';
export const ORIGIN=import.meta.env?.VITE_PROPERTY_ORIGIN||'';
let transportOverride; // test injection only; not exposed to DOM
export function setTestTransport(fn){transportOverride=fn}
export class ApiError extends Error{constructor(message,status){super(message);this.status=status}}
export async function request(path,{method='GET',token,data}={}){
 if(!ORIGIN&&!transportOverride)throw Error('Dedicated property cloud is not configured');
 if(!/^\/(health|login|register|resend|reset|logout|onboard|invite|staff|staff\/revoke|snapshot|operations|fiscal\/status|fiscal\/test-status)$/.test(path))throw Error('Invalid endpoint');
 const url=ORIGIN+'/api/mobile'+path,headers={'Content-Type':'application/json',Accept:'application/json',...(token?{Authorization:'Bearer '+token}:{})};
 let status,body;
 if(transportOverride){({status,data:body}=await transportOverride({url,method,headers,data}))}
 else if(Capacitor.isNativePlatform()){({status,data:body}=await CapacitorHttp.request({url,method,headers,data,disableRedirects:true,connectTimeout:12000,readTimeout:32000}))}
 else{const r=await fetch(url,{method,headers,body:data?JSON.stringify(data):undefined,redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(32000)});status=r.status;body=await r.json()}
 if(status<200||status>=300)throw new ApiError(typeof body?.detail==='string'?body.detail:'Cloud request failed',status);return body;
}
export async function accountRequest(action,data,token){return request('/'+action,{method:'POST',data,token})}
export async function cloudLogin(email,password){let h=await request('/health');if(h.protocol!=='hospitality-cloud-v1'||!h.enabled||h.fiscal_live!==false)throw Error('Mobile cloud is not enabled on the verified staging server. Use fictional demo mode.');return request('/login',{method:'POST',data:{email,password}})}
export async function syncQueue({base,queue,token,persist,fetcher=request}){
 let snapshot=base,remaining=[...queue],error=null;
 while(remaining.length){
  const q=remaining[0];
  try{
   await fetcher('/operations',{method:'POST',token,data:{id:q.id,kind:q.kind,data:q.data,captured_at:q.captured_at}});
   const fresh=await fetcher('/snapshot',{token});
   if(fresh.actor.id!==base.actor.id||fresh.actor.property_id!==base.actor.property_id)throw Error('Account mismatch');
   const next=remaining.slice(1);await persist(fresh,next);snapshot=fresh;remaining=next;
  }catch(e){error={id:q.id,message:e.message,status:e.status||0};break}
 }
 if(!remaining.length){
  try{const fresh=await fetcher('/snapshot',{token});if(fresh.actor.id!==base.actor.id||fresh.actor.property_id!==base.actor.property_id)throw Error('Account mismatch');await persist(fresh,[]);snapshot=fresh}catch(e){error={message:e.message,status:e.status||0}}
 }
 return {base:snapshot,queue:remaining,error};
}
