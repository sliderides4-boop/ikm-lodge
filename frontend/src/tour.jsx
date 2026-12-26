import React,{useEffect,useRef,useState,lazy,Suspense} from 'react';
import {Box,ArrowUpRight,RotateCcw,MousePointer2,ArrowDown} from 'lucide-react';
const LocalTour=lazy(()=>import('./local-tour.jsx'));
const LOCAL_LINK='https://vinish.dev/free-3d-models/premium-bedrooms';
export const SAMPLE_MODEL='sample-bedroom';
const SKETCHFAB_SAMPLE='714b70694e2943c68cfc3ed31234dbce';
const SAMPLE_URL='https://sketchfab.com/3d-models/modern-bedroom-baking-'+SKETCHFAB_SAMPLE;
const SDK_VERSION='1.12.1';
const angles=[
  {name:'The arrival',copy:'Take in the room’s layout from the featured viewpoint.',angle:0,zoom:1},
  {name:'Rest & unwind',copy:'Angle left to appreciate the sleeping area and textures.',angle:-0.43,zoom:1},
  {name:'A different perspective',copy:'Move around the room to explore the furniture and light.',angle:0.58,zoom:1.05},
  {name:'Look a little closer',copy:'Ease into a closer view of the design and details.',angle:0.15,zoom:.72}
];
let sdkPromise;
function loadSDK(){
 if(window.Sketchfab)return Promise.resolve(window.Sketchfab);
 if(!sdkPromise)sdkPromise=new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   script.src='https://static.sketchfab.com/api/sketchfab-viewer-'+SDK_VERSION+'.js';
   script.async=true;
   const fail=()=>{script.remove();reject(new Error('Viewer SDK unavailable'))};
   const timer=setTimeout(fail,12000);
   script.onload=()=>{clearTimeout(timer);window.Sketchfab?resolve(window.Sketchfab):fail()};
   script.onerror=()=>{clearTimeout(timer);fail()};
   document.head.append(script);
 }).catch(e=>{sdkPromise=null;throw e});
 return sdkPromise;
}
function validCamera(camera){
 return [camera?.position,camera?.target].every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite));
}
export default function Tour({modelId=SAMPLE_MODEL,poster="/photos/tour.webp"}){
 const isSample=modelId===SAMPLE_MODEL;
 const externalId=isSample?SKETCHFAB_SAMPLE:modelId;
 const modelLink=isSample?SAMPLE_URL:'https://sketchfab.com/models/'+externalId;
 const embedLink='https://sketchfab.com/models/'+externalId+'/embed?autostart=1&ui_theme=dark';
 const iframe=useRef(null),apiRef=useRef(null),base=useRef(null),steps=useRef(null);
 const [mode,setMode]=useState(isSample?'local':'external'),[started,setStarted]=useState(false);
 const [failure,setFailure]=useState(false);
 const [status,setStatus]=useState('idle'),[selected,setSelected]=useState(0),[reset,setReset]=useState(0),[attempt,setAttempt]=useState(0);
 const local=mode==='local', direct=mode==='direct', cameraAvailable=local||status==='ready';
 const iframeProps={allow:'autoplay; fullscreen; xr-spatial-tracking; execution-while-out-of-viewport; execution-while-not-rendered; web-share',allowFullScreen:true,referrerPolicy:'strict-origin-when-cross-origin',className:'tour-iframe'};
 useEffect(()=>{
   if(!started||mode!=='external')return;
   let disposed=false,viewerReady=false,cameraTimer;
   setStatus('loading');
   const fallback=()=>{if(!disposed&&!viewerReady){setFailure(true);setMode(isSample?'local':'unavailable');setStatus('unavailable')}};
   const timer=setTimeout(fallback,25000);
   loadSDK().then(Sketchfab=>{
     if(disposed||!iframe.current)return;
     const client=new Sketchfab(SDK_VERSION,iframe.current);
     client.init(externalId,{
       autostart:1,ui_theme:'dark',ui_infos:1,
       success:api=>{
         if(disposed)return;
         apiRef.current=api;
         api.addEventListener('viewerready',()=>{
           if(disposed||viewerReady)return;
           viewerReady=true;
           clearTimeout(timer);
           // The frame is usable already. A camera API failure must never conceal it.
           setStatus('camera-pending');
           cameraTimer=setTimeout(()=>{if(!disposed&&!base.current)setStatus('manual')},5000);
           try{
             api.getCameraLookAt((err,camera)=>{
               if(disposed)return;
               clearTimeout(cameraTimer);
               if(err||!validCamera(camera)){setStatus('manual');return}
               base.current=camera;
               setStatus('ready');
             });
           }catch{clearTimeout(cameraTimer);setStatus('manual')}
         });
         try{api.start()}catch{fallback()}
       },
       error:fallback
     });
   }).catch(fallback);
   return()=>{
     disposed=true;clearTimeout(timer);clearTimeout(cameraTimer);
     if(apiRef.current)try{apiRef.current.stop()}catch{}
     apiRef.current=null;base.current=null;
   };
 },[started,mode,externalId,attempt,isSample]);
 useEffect(()=>{
   if(mode!=='external'||status!=='ready'||!base.current)return;
   const {position,target}=base.current,a=angles[selected],d=position.map((v,i)=>v-target[i]),cos=Math.cos(a.angle),sin=Math.sin(a.angle);
   const result=[target[0]+(d[0]*cos-d[1]*sin)*a.zoom,target[1]+(d[0]*sin+d[1]*cos)*a.zoom,target[2]+d[2]*a.zoom];
   try{apiRef.current?.setCameraLookAt(result,target,window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:1.6)}catch{setStatus('manual')}
 },[mode,status,selected,reset]);
 useEffect(()=>{
   const node=steps.current;if(!node||!started||!cameraAvailable)return;
   const ob=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting)setSelected(Number(e.target.dataset.index))},{root:node,threshold:.65});
   Array.from(node.children).forEach(n=>ob.observe(n));return()=>ob.disconnect();
 },[started,cameraAvailable]);
 function choose(i){setSelected(i);steps.current?.children[i]?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'smooth'})}
 function selectMode(next){setFailure(false);setMode(next);setStatus(next==='external'?'loading':next==='direct'?'direct':'idle');setStarted(true);setSelected(0);setAttempt(v=>v+1)}
 const notice=direct?'Standard Sketchfab embed. If the provider reports an error, use Open in new tab.':status==='manual'?'The room is loaded. Use the viewer’s own controls; preset camera control is unavailable.':status==='camera-pending'?'Room loaded; preparing guided camera controls.':status==='loading'?'Connecting to Sketchfab… you can switch to the standard viewer at any time.':'';
 return <section className="tour-section" aria-label={isSample?'Interactive sample room tour':'Interactive property room tour'}>
   <div className="tour-heading"><div><span className="eyebrow dark"><Box size={15}/> EXPLORE IN 3D</span><h2>Look around before you book.</h2><p>{isSample?'Choose either concept-room tour. Both are illustrative, not scans of an actual lodge.':'A room model provided by lodge staff. Use the model’s controls to explore.'}</p></div><span className="tour-kicker"><MousePointer2 size={18}/> Drag · Zoom · Explore</span></div>
   {isSample&&<div className="tour-selector" role="group" aria-label="Choose 3D viewer">
     <button type="button" className={local?'secondary active':'secondary'} aria-pressed={local} onClick={()=>selectMode('local')}><Box size={16}/> Built-in room</button>
     <button type="button" className={!local?'secondary active':'secondary'} aria-pressed={!local} onClick={()=>selectMode('external')}><Box size={16}/> Sketchfab room</button>
   </div>}
   {failure&&<div className="tour-failure" role="status"><div><b>Sketchfab did not finish loading.</b><p>{isSample?'Switched to the built-in room instead.':'This property model is temporarily unavailable here.'} You can still try the original model directly.</p></div><a href={modelLink} target="_blank" rel="noopener">Open on Sketchfab <ArrowUpRight size={15}/></a><button type="button" className="text-btn" onClick={()=>selectMode('direct')}>Try standard embed</button></div>}
   <div className="tour-workspace">
     <div className="tour-window">
       {(!started||mode==='unavailable')?<div className="tour-poster"><img src={poster} alt={isSample?'Illustration of a sample bedroom walkthrough':'Room preview photograph'}/><div className="tour-poster-overlay"><span className="tour-tag">LIVE 3D EXPERIENCE</span><button className="primary tour-start" onClick={()=>mode==='unavailable'?selectMode('external'):setStarted(true)}><Box size={20}/> {mode==='unavailable'?'Retry 3D room tour':'Launch 3D room tour'} <ArrowUpRight size={17}/></button><small>{local?'Loads the locally hosted textured room.':'Loads the interactive viewer from Sketchfab.'}</small></div></div>:local?<Suspense fallback={<div className="tour-iframe tour-loading">Preparing 3D graphics…</div>}><LocalTour selected={selected} reset={reset}/></Suspense>:direct?<iframe key={'direct-'+attempt} src={embedLink} title="Standard Sketchfab room viewer" {...iframeProps}/>:<iframe key={'sdk-'+attempt} ref={iframe} title="Interactive Sketchfab room tour" {...iframeProps}/>}
       <div className="tour-bottom"><span><Box size={15}/> {isSample?'Illustrative room · 3D model':'Room visualization · 3D model'}</span><a href={local?LOCAL_LINK:embedLink} target="_blank" rel="noopener">{local?'Model source':'Open full viewer'} <ArrowUpRight size={14}/></a></div>
     </div>
     <div className="tour-controls">
       <div className="tour-controls-head"><span>{cameraAvailable?'VIRTUAL WALKTHROUGH':'INTERACTIVE VIEWER'}</span>{cameraAvailable&&<strong>{String(selected+1).padStart(2,'0')} / 04</strong>}</div>
       {cameraAvailable?<><div ref={steps} className="tour-steps" tabIndex={0} aria-label="Scroll to change camera angle">{angles.map((a,i)=><button type="button" key={a.name} data-index={i} onClick={()=>{if(!started)setStarted(true);choose(i)}} className={selected===i?'tour-step selected':'tour-step'}><span>0{i+1}</span><div><b>{a.name}</b><small>{a.copy}</small></div><ArrowDown size={15}/></button>)}</div>
       <div className="tour-controls-bottom"><div className="tour-dots">{angles.map((a,i)=><button aria-label={'Camera '+a.name} key={i} className={selected===i?'active':''} onClick={()=>{if(!started)setStarted(true);choose(i)}}/>)}</div><button className="text-btn" onClick={()=>{choose(0);setReset(v=>v+1)}}><RotateCcw size={15}/> Reset camera</button></div></>:<div className="tour-external-help"><b>Explore freely</b><p>Drag to rotate or use the viewer’s zoom and fullscreen controls.</p><p role="status" data-viewer-state={status}>{notice||'Launch the room tour to begin.'}</p></div>}
       {!local&&<div className="tour-viewer-actions">
         {(mode==='external'||mode==='unavailable')&&<button type="button" className="secondary" onClick={()=>selectMode('direct')}>Use standard viewer</button>}
         {mode==='direct'&&<button type="button" className="secondary" onClick={()=>selectMode('external')}><RotateCcw size={15}/> Retry guided camera</button>}
         <a className="secondary" href={embedLink} target="_blank" rel="noopener">Open in new tab <ArrowUpRight size={15}/></a>
         {isSample&&<button type="button" className="text-btn" onClick={()=>selectMode('local')}>Switch to built-in room</button>}
       </div>}
     </div>
   </div>
   <p className="fine tour-credit">{isSample?local?<>“Scandinavian Light Bedroom” by <a href={LOCAL_LINK} target="_blank" rel="noreferrer">vinish.dev</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. Downloaded and hosted with IKM Lodge.</>:<>“Modern Bedroom - Baking” by <a href={modelLink} target="_blank" rel="noreferrer">RaynaudL</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>, streamed from Sketchfab.</>:<>Model attribution is displayed in the official viewer. Only property-owned or appropriately licensed models should be attached.</>}</p>
 </section>
}
