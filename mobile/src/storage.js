// Sensitive mobile data is encrypted at rest with a user-entered staff password.
// No server auth token or password is persisted. Demo has a separate fictional-only store.
const enc=new TextEncoder(),dec=new TextDecoder();
const b64=bytes=>btoa(Array.from(new Uint8Array(bytes),v=>String.fromCharCode(v)).join(''));
const un64=s=>Uint8Array.from(atob(s),v=>v.charCodeAt(0));
export const DEMO_KEY='hospitality-demo-v1';
const normalize=email=>email.trim().toLowerCase();
export async function accountKey(email){const h=await crypto.subtle.digest('SHA-256',enc.encode(normalize(email)));return 'hospitality-cloud-cache-v2-'+Array.from(new Uint8Array(h),n=>n.toString(16).padStart(2,'0')).join('')}
export async function derive(password,salt){const raw=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},raw,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
export class VaultUnlockError extends Error{}
export async function hasVault(email,storage=localStorage){return storage.getItem(await accountKey(email))!==null}
export function sameWorkspace(a,b){return !!a?.id&&!!a?.property_id&&a.id===b?.id&&a.property_id===b?.property_id&&a.role===b?.role}
export async function openVault(email,password,storage=localStorage){const name=await accountKey(email);const token=storage.getItem(name);if(!token)return null;
 const pack=JSON.parse(token),salt=un64(pack.salt),key=await derive(password,salt);
 try{const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(pack.iv),additionalData:enc.encode(name)},key,un64(pack.data));return {name,salt,key,data:JSON.parse(dec.decode(raw))}}catch{throw new VaultUnlockError('Could not unlock existing workspace. Do not clear it if it has unsynced work.')}
}
export async function newVault(email,password){const salt=crypto.getRandomValues(new Uint8Array(16));return {name:await accountKey(email),salt,key:await derive(password,salt)}}
export async function saveVault(vault,value,storage=localStorage){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(vault.name)},vault.key,enc.encode(JSON.stringify(value)));storage.setItem(vault.name,JSON.stringify({v:1,salt:b64(vault.salt),iv:b64(iv),data:b64(data)}))}
export function offlineValid(value,now=Date.now()){return value.lastAuthorizedAt<=now&&now-value.lastAuthorizedAt<=24*3600*1000}

// The caller must have obtained the snapshot and actor via fresh online sign-in.
// Decrypt first, verify tenant/role, then atomically replace the single storage
// item under the newly derived key. Never discard or regenerate queued events.
export async function recoverVault(email,oldPassword,newPassword,base,actor,storage=localStorage){
 const previous=await openVault(email,oldPassword,storage);
 if(!previous||previous.data.demo!==false||!Array.isArray(previous.data.queue)||!sameWorkspace(previous.data.base?.actor,actor)||!sameWorkspace(base?.actor,actor))throw Error('Account mismatch; existing workspace preserved');
 const vault=await newVault(email,newPassword);
 const value={demo:false,base,queue:previous.data.queue,lastAuthorizedAt:Date.now()};
 await saveVault(vault,value,storage);
 return {vault,value};
}
