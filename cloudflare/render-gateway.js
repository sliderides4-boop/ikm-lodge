// Cloudflare hosts React static assets; Render hosts the Python API.
// Only use the Render hostname supplied by the configured account.
const limitedPaths = new Set(['/api/bookings','/api/lookup','/api/admin/login','/api/assistant','/api/customer/signup','/api/customer/login','/api/customer/session','/api/customer/recover','/api/customer/claim','/api/customer/bookings','/api/customer/logout','/api/customer/password']);
function json(status, detail) {return Response.json({detail},{status,headers:{'Cache-Control':'no-store'}})}
export default {
 async fetch(request,env) {
  const src=new URL(request.url);
  if(!src.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
  let origin;
  try {
    origin=new URL(env.RENDER_ORIGIN);
    if(origin.protocol!=='https:'||!origin.hostname.endsWith('.onrender.com')||origin.hostname==='replace-me.onrender.com'||origin.pathname!=='/'||origin.username||origin.password) throw Error();
  } catch {return json(503,'Render origin is not configured')}
  if(request.method==='POST'&&limitedPaths.has(src.pathname)){
   const result=await env.RATE_LIMITER.limit({key:(request.headers.get('cf-connecting-ip')||'unknown')+':'+src.pathname});
   if(!result.success)return json(429,'Too many requests. Try again shortly.');
  }
  const target=new URL(src.pathname+src.search,origin.origin);
  // Do not forward a user-supplied origin key or any browser cookies.
  const headers=new Headers(request.headers);
  const customer=src.pathname.startsWith('/api/customer/');
  const refresh=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('ikm_customer_refresh='));
  headers.delete('cookie');
  if(customer&&refresh&&/^ikm_customer_refresh=[A-Za-z0-9._-]+$/.test(refresh))headers.set('cookie',refresh);
  headers.delete('host');headers.delete('x-ikm-origin-key');
  if(env.RENDER_ORIGIN_KEY)headers.set('x-ikm-origin-key',env.RENDER_ORIGIN_KEY);
  try{
   const resp=await fetch(target,{method:request.method,headers,body:request.method==='GET'||request.method==='HEAD'?undefined:request.body,redirect:'manual'});
   if(resp.status>=300&&resp.status<400)return json(502,'Unexpected backend redirect');
   const safe=new Headers(resp.headers);const cookie=resp.headers.get('set-cookie');
   safe.delete('set-cookie');
   if(customer&&cookie&&cookie.startsWith('ikm_customer_refresh=')&&!/;\s*domain=/i.test(cookie))safe.set('set-cookie',cookie);
   safe.set('Cache-Control','no-store');safe.set('X-Robots-Tag','noindex');
   return new Response(resp.body,{status:resp.status,headers:safe});
  }catch{return json(503,'Backend is temporarily unavailable')}
 }
};
