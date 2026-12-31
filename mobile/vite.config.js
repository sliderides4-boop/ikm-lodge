import {defineConfig,loadEnv} from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({mode})=>{
 const raw=loadEnv(mode,process.cwd(),'VITE_').VITE_PROPERTY_ORIGIN||'';
 if(raw){const url=new URL(raw);if(url.protocol!=='https:'||url.origin!==raw||url.username||url.password)throw Error('VITE_PROPERTY_ORIGIN must be an exact HTTPS origin');}
 return {plugins:[react(),{name:'property-csp',transformIndexHtml(html){return html.replace('%PROPERTY_CONNECT_SRC%',raw?' '+raw:'')}}],base:'./',build:{outDir:'www',emptyOutDir:true},server:{host:'127.0.0.1'}};
});
