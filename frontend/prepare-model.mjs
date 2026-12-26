import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const model = new URL('./public/models/scandinavian-light-bedroom.glb', import.meta.url);
const source = 'https://vinish-characters.pages.dev/premium-bedrooms/scandinavian-light-bedroom.glb';
const digest = 'c2abfdcde10fed5d85601fe6049f1f7e0b1f46ddd06ee4624deb2ec191b918de';
const valid = bytes => bytes.length === 5904524 && createHash('sha256').update(bytes).digest('hex') === digest;
try { if(valid(await readFile(model))) process.exit(0); } catch {}
let error;
for(let attempt=0;attempt<3;attempt++){
 try {
  const response=await fetch(source,{signal:AbortSignal.timeout(45000)});
  if(!response.ok) throw new Error('HTTP '+response.status);
  const bytes=Buffer.from(await response.arrayBuffer());
  if(!valid(bytes)) throw new Error('Model checksum mismatch');
  await mkdir(new URL('./public/models/',import.meta.url),{recursive:true});
  await writeFile(model,bytes); console.log('Downloaded and verified CC BY 4.0 bedroom asset'); process.exit(0);
 } catch(e){error=e;await new Promise(r=>setTimeout(r,1000*(attempt+1)))}
}
throw error;
