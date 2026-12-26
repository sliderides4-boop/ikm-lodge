import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
// CC BY 4.0 model by vinish.dev; exact original bytes stored in this repository.
// No upstream network request is needed to build or run the room.
const asset = new URL('./vendor/scandinavian-light-bedroom.glb.gz', import.meta.url);
const model = new URL('./public/models/scandinavian-light-bedroom.glb', import.meta.url);
const digest = 'c2abfdcde10fed5d85601fe6049f1f7e0b1f46ddd06ee4624deb2ec191b918de';
const valid=bytes=>bytes.length===5904524&&createHash('sha256').update(bytes).digest('hex')===digest;
const bytes=gunzipSync(await readFile(asset));
if(!valid(bytes))throw new Error('Vendored model checksum mismatch');
await mkdir(new URL('./public/models/',import.meta.url),{recursive:true});
await writeFile(model,bytes);
console.log('Verified bundled CC BY 4.0 room model');
