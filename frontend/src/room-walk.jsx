import React,{useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {ArrowUp,ArrowDown,ArrowLeft,ArrowRight,RotateCcw,Expand,Info,MousePointer2,Footprints} from 'lucide-react';

const EYE=1.62, R=.18;
// Coordinates are in metres, relative to the source room floor. Movement is constrained in XZ; camera pitch never moves the floor.
const entry={x:1.47,z:3.20,yaw:.13,pitch:0};
const spots=[
 {id:'entry',label:'Entrance',x:1.47,z:3.20,yaw:.13,pitch:0,route:[]},
 {id:'bed',label:'Bed & linens',x:.05,z:1.28,yaw:0,pitch:-.17,route:[[1.47,1.45],[.05,1.28]]},
 {id:'window',label:'Window lounge',x:-.90,z:.62,yaw:1.35,pitch:-.10,route:[[1.47,1.45],[.05,1.28],[-.90,.62]]},
 {id:'storage',label:'Dressing area',x:1.30,z:.62,yaw:-.60,pitch:-.04,route:[[1.47,1.45],[1.30,.62]]}
];
const furniture=[
 {id:'bed',label:'Queen bed',names:['Bed','Bed_Mattress','Bed_Duvet','Bed_Throw','Pillows'],description:'An upholstered headboard, fresh layered linens and a warm rust-coloured knitted throw.',detail:'Illustrative queen-size sleeping area · wood frame · layered textiles'},
 {id:'nightstands',label:'Bedside lighting',names:['Nightstand_L','Nightstand_R','Table_Lamp_L','Table_Lamp_R','Nightstand_L_Books','Nightstand_R_Books'],description:'Matching timber nightstands with softly glowing lamps and decorative books.',detail:'Warm lighting · bedside storage'},
 {id:'window',label:'Window & curtains',names:['Window','Curtains','Curtain_Rod'],description:'A generous window with light-filtering curtains and natural daylight.',detail:'Sheer curtains · daylight · landscape view'},
 {id:'lounge',label:'Reading chair',names:['Lounge_Chair','Floor_Lamp'],description:'A comfortable textured accent chair paired with a reading lamp.',detail:'Upholstered seating · reading nook'},
 {id:'storage',label:'Dressing & storage',names:['Chest_Of_Drawers','Chest_Decor','Wardrobe','Mirror'],description:'A wardrobe, chest of drawers, framed mirror and decorative accessories.',detail:'Wardrobe · drawer storage · mirror'},
 {id:'art',label:'Wall art',names:['Art_Left','Art_Right'],description:'Framed artwork creates a calm, coordinated bedroom palette.',detail:'Botanical-inspired art · natural timber frames'},
 {id:'plant',label:'Greenery',names:['Plant'],description:'An indoor plant in a woven basket brings a natural lodge-inspired accent.',detail:'Green foliage · woven planter'},
 {id:'bench',label:'Foot-of-bed bench',names:['Bench','Bench_Decor'],description:'A solid timber bench makes a useful place to set a bag or sit while getting ready.',detail:'Timber bench · soft folded textile'},
 {id:'rug',label:'Woven area rug',names:['Rug'],description:'A textured woven rug grounds the bedroom and softens the oak floor.',detail:'Woven fabric · warm neutral palette'},
 {id:'pendant',label:'Pendant light',names:['Pendant'],description:'A softly diffused ceiling pendant provides warm ambient lighting.',detail:'Fabric shade · warm white light'}
];
const obstacleNames=['Bed','Bench','Nightstand_L','Nightstand_R','Lounge_Chair','Floor_Lamp','Plant','Chest_Of_Drawers','Wardrobe'];
const tint={
 Accent_Plaster:'#57776b',Wall_Plaster:'#e8d9c1',Ceiling_Plaster:'#f6eee0',
 Oak_Floor:'#b88a59',Oak:'#926344',Headboard_Linen:'#6f8b7b',Knit_Oat:'#c37b50',
 Pillow_Sage:'#376f58',Pillow_Linen:'#e5d1af',Pillow_Boucle:'#d4a77b',
 Boucle_Cream:'#c9af88',Rug_Wool:'#c4b397',Cabinet_White:'#d1c7ad',
 Ceramic_White:'#ecdec4',Curtain_Sheer:'#f2e7d4',Book_Sage:'#376f58',Book_Clay:'#a96549'
};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const angleDiff=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

export default function RoomWalk({onReady}){
 const host=useRef(null),canvasHost=useRef(null),controller=useRef(null),keys=useRef(new Set());
 const [status,setStatus]=useState('loading'),[selected,setSelected]=useState(null),[pose,setPose]=useState(entry),[visited,setVisited]=useState(false);
 const [full,setFull]=useState(false),[walking,setWalking]=useState(false);
 useEffect(()=>{
  let disposed=false,renderer,env,pmrem,observer,visibilityObserver,frame,previous=0,visible=true,loaded=false,lastState=0;
  const scene=new THREE.Scene();scene.background=new THREE.Color('#ded3be');
  const camera=new THREE.PerspectiveCamera(68,1,.045,60);camera.rotation.order='YXZ';
  let player={...entry},colliders=[],model,guide=null,mouse=null,press=null;
  const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();
  const box=new THREE.Box3();
  const keySet=keys.current;
  function sync(){if(disposed)return;setPose({...player});if(player.z<2.13)setVisited(true)}
  function apply(){camera.position.set(player.x,EYE+.01,player.z);camera.rotation.set(player.pitch,player.yaw,0,'YXZ')}
  // A two-dimensional capsule boundary and furniture collision keep the guest inside the room and on its floor.
  function allowed(x,z){
   if(x<-2.6+R||x>2.6-R||z<-2.3+R||z>3.8-R)return false;
   if(z>2.3-R&&(x<.90+R||x>2.18-R))return false;
   return !colliders.some(b=>x>b.min.x-R&&x<b.max.x+R&&z>b.min.z-R&&z<b.max.z+R);
  }
  function move(dx,dz){if(allowed(player.x+dx,player.z))player.x+=dx;if(allowed(player.x,player.z+dz))player.z+=dz}
  function cancelGuide(){guide=null;setWalking(false)}
  function reset(){cancelGuide();keySet.clear();player={...entry};setSelected(null);setVisited(false);apply();sync()}
  function walkTo(id){
   if(!loaded)return;
   const spot=spots.find(s=>s.id===id);if(!spot)return;
   if(distance(player,spot)<.08&&Math.abs(angleDiff(player.yaw,spot.yaw))<.04)return;
   // Use a fine walkable navigation grid so guided movement never clips through furnishings or walls.
   const route=findPath(player,spot,allowed);
   if(!route){setWalking(false);return}
   guide={points:route,spot};setWalking(true);setSelected(null);
  }
  function select(item){setSelected(item)}
  function pick(px,py){
   const canvas=renderer.domElement,r=canvas.getBoundingClientRect();
   pointer.set((px-r.left)/r.width*2-1,-(py-r.top)/r.height*2+1);
   ray.setFromCamera(pointer,camera);
   const hits=ray.intersectObjects(scene.children,true).filter(h=>h.object.visible&&h.object.isMesh);
   const hit=hits[0];if(!hit)return;let current=hit.object;while(current){const id=current.userData.furnitureId;if(id){select(furniture.find(f=>f.id===id));return}current=current.parent}
  }
  function keydown(e){
   if(!host.current?.contains(document.activeElement)||e.altKey||e.ctrlKey||e.metaKey)return;
   if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright','q','e'].includes(e.key.toLowerCase())){
    e.preventDefault();cancelGuide();keySet.add(e.key.toLowerCase());
   }
   if(e.key==='Escape'){setSelected(null);keySet.clear()}
  }
  function keyup(e){keySet.delete(e.key.toLowerCase())}
  const clear=()=>{keySet.clear();mouse=null;press=null};
  const focusOut=e=>{if(host.current&&!host.current.contains(e.relatedTarget))clear()};
  function down(e){
   if(e.button!==0&&e.pointerType!=='touch')return;
   renderer.domElement.focus({preventScroll:true});mouse={x:e.clientX,y:e.clientY};press={x:e.clientX,y:e.clientY,moved:false};
   renderer.domElement.setPointerCapture(e.pointerId);
  }
  function drag(e){
   if(!mouse)return;
   const dx=e.clientX-mouse.x,dy=e.clientY-mouse.y;mouse={x:e.clientX,y:e.clientY};
   if(Math.hypot(e.clientX-press.x,e.clientY-press.y)>4)press.moved=true;
   if(press.moved){cancelGuide();player.yaw-=dx*.005;player.pitch=clamp(player.pitch-dy*.004,-1.08,1.08);apply();sync()}
  }
  function up(e){if(press&&!press.moved)pick(e.clientX,e.clientY);mouse=null;press=null}
  function setStep(key,on){cancelGuide();if(on)keySet.add(key);else keySet.delete(key)}
  try{
   renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'});
   renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
   renderer.outputColorSpace=THREE.SRGBColorSpace;
   renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.96;
   renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
   const canvas=renderer.domElement;canvas.tabIndex=0;canvas.setAttribute('aria-label','First-person room view; use WASD to walk and drag to look, click furniture for details');canvas.style.touchAction='none';
   canvasHost.current.appendChild(canvas);
   canvas.addEventListener('pointerdown',down);canvas.addEventListener('pointermove',drag);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',clear);
   window.addEventListener('keydown',keydown);window.addEventListener('keyup',keyup);window.addEventListener('blur',clear);host.current.addEventListener('focusout',focusOut);
   pmrem=new THREE.PMREMGenerator(renderer);const environment=new RoomEnvironment();env=pmrem.fromScene(environment,.06);environment.dispose();
   scene.environment=env.texture;scene.environmentIntensity=.43;
   scene.add(new THREE.HemisphereLight(0xffe8c8,0x706050,.62));
   const sun=new THREE.DirectionalLight(0xfff1d7,2.15);sun.position.set(-2.30,2.36,.65);sun.target.position.set(.9,.45,-1.05);sun.castShadow=true;sun.shadow.mapSize.set(1536,1536);Object.assign(sun.shadow.camera,{left:-4,right:4,top:4,bottom:-4,near:.1,far:12});sun.shadow.bias=-.0004;sun.shadow.normalBias=.025;sun.shadow.radius=3;scene.add(sun,sun.target);
   const fill=new THREE.PointLight(0xffbb79,6,7,2);fill.position.set(0,2.52,.6);scene.add(fill);
   const hallLight=new THREE.PointLight(0xffddaa,12,6,2);hallLight.position.set(1.52,2.40,3.0);scene.add(hallLight);
   const resize=()=>{if(disposed||!canvasHost.current)return;const{clientWidth:w,clientHeight:h}=canvasHost.current;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()};
   observer=new ResizeObserver(resize);observer.observe(canvasHost.current);resize();
   visibilityObserver=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;if(!visible)clear()});visibilityObserver.observe(canvasHost.current);
   const loader=new GLTFLoader();
   loader.load('/models/scandinavian-light-bedroom.glb',asset=>{
    if(disposed){dispose(asset.scene);return}
    model=asset.scene;
    model.traverse(o=>{
     if(o.isMesh){
      o.castShadow=true;o.receiveShadow=true;
      const materials=Array.isArray(o.material)?o.material:[o.material];
      for(const material of materials){if(tint[material?.name]&&material.color)material.color.set(tint[material.name]);if(material?.name==='Mirror_Glass'){material.metalness=.85;material.roughness=.12}}
     }
     if(o.isLight)o.intensity*=.8;
    });
    scene.add(model);
    model.updateMatrixWorld(true);
    // Keep the real room's ceiling and entrance. Fill the formerly open cutaway with a doorway and an entry vestibule.
    buildEntrance(scene);
    addInteriorDetails(scene,model);
    colliders=obstacleNames.flatMap(name=>{const o=model.getObjectByName(name);return o?[new THREE.Box3().setFromObject(o)]:[]});
    for(const f of furniture)for(const name of f.names){const o=model.getObjectByName(name);if(o){o.userData.furnitureId=f.id}}
    apply();loaded=true;setStatus('ready');sync();onReady?.();
   },undefined,()=>{if(!disposed)setStatus('error')});
   controller.current={reset,walkTo,setStep,select,look(dx,dy){cancelGuide();player.yaw+=dx;player.pitch=clamp(player.pitch+dy,-1.08,1.08);apply();sync()}};
   function render(now){
    if(disposed)return;frame=requestAnimationFrame(render);const dt=Math.min(.10,(now-(previous||now))/1000);previous=now;if(!visible||!loaded)return;
    if(guide){
     const next=guide.points[0];
     const spot=guide.spot;
     if(next){const dx=next.x-player.x,dz=next.z-player.z,d=Math.hypot(dx,dz);if(d<.045){guide.points.shift()}else{const s=Math.min(d,dt*1.45);move(dx/d*s,dz/d*s);const desired=Math.atan2(-dx,-dz);player.yaw+=clamp(angleDiff(player.yaw,desired),-2.2*dt,2.2*dt);player.pitch*=Math.max(0,1-dt*4)}}
     else{const diff=angleDiff(player.yaw,spot.yaw);player.yaw+=clamp(diff,-1.8*dt,1.8*dt);player.pitch+=(spot.pitch-player.pitch)*Math.min(1,dt*6);if(Math.abs(diff)<.035&&Math.abs(player.pitch-spot.pitch)<.02){player.yaw=spot.yaw;player.pitch=spot.pitch;cancelGuide();sync()}}
    }else{
     const f=(keySet.has('w')||keySet.has('arrowup')?1:0)-(keySet.has('s')||keySet.has('arrowdown')?1:0),s=(keySet.has('d')?1:0)-(keySet.has('a')?1:0);
     const turn=(keySet.has('arrowleft')||keySet.has('q')?1:0)-(keySet.has('arrowright')||keySet.has('e')?1:0);
     if(turn)player.yaw+=turn*dt*1.75;
     if(f||s){const n=Math.hypot(f,s),speed=1.55*dt/n;move((-Math.sin(player.yaw)*f+Math.cos(player.yaw)*s)*speed,(-Math.cos(player.yaw)*f-Math.sin(player.yaw)*s)*speed)}
    }
    apply();renderer.render(scene,camera);
    if(now-lastState>100&&(guide||keySet.size)){lastState=now;sync()}
   }
   frame=requestAnimationFrame(render);
  }catch(e){console.warn('Room renderer unavailable',e);setStatus('error')}
  return()=>{disposed=true;cancelAnimationFrame(frame);clear();window.removeEventListener('keydown',keydown);window.removeEventListener('keyup',keyup);window.removeEventListener('blur',clear);host.current?.removeEventListener('focusout',focusOut);observer?.disconnect();visibilityObserver?.disconnect();renderer?.domElement.remove();dispose(scene);env?.dispose();pmrem?.dispose();renderer?.dispose();controller.current=null;};
 },[]);
 useEffect(()=>{const f=()=>setFull(document.fullscreenElement===host.current);document.addEventListener('fullscreenchange',f);return()=>document.removeEventListener('fullscreenchange',f)},[]);
 function toggleFullscreen(){if(document.fullscreenElement===host.current)document.exitFullscreen?.();else host.current?.requestFullscreen?.().catch(()=>{})}
 function hold(key){return {onPointerDown:e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);controller.current?.setStep(key,true)},onPointerUp:()=>controller.current?.setStep(key,false),onPointerCancel:()=>controller.current?.setStep(key,false),onLostPointerCapture:()=>controller.current?.setStep(key,false),onKeyDown:e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();controller.current?.setStep(key,true)}},onKeyUp:()=>controller.current?.setStep(key,false)}}
 return <div className={'room-walk'+(full?' room-full':'')} ref={host} data-room-status={status}>
   <div className="walk-viewport" ref={canvasHost} data-tour-state={status} data-position={JSON.stringify({x:Math.round(pose.x*100)/100,y:EYE,z:Math.round(pose.z*100)/100,yaw:Math.round(pose.yaw*100)/100})}>
    {status!=='ready'&&<div className="walk-unavailable" role="status"><img src="/photos/tour.webp" alt="Illustrative room preview"/><div><b>{status==='loading'?'Rendering your room…':'Live 3D is unavailable on this device'}</b><p>{status==='loading'?'Preparing textures, lighting and interactive furnishings.':'Enable WebGL or hardware acceleration in your browser, or use the room photos to explore.'}</p></div></div>}
    {status==='ready'&&<><div className="walk-top"><span><span className="walk-live-dot"/> LIVE 3D · {visited?'INSIDE ROOM':'ENTRY'}</span><button type="button" className="walk-icon" title="Fullscreen" aria-label="Fullscreen" onClick={toggleFullscreen}><Expand size={19}/></button></div>
     <div className="walk-reticle" aria-hidden="true"/>
     <div className="walk-bottom-over"><div className="walk-map" aria-label="Room floor plan"><svg viewBox="0 0 100 110" role="img" aria-label="Current position in room"><rect x="8" y="5" width="84" height="74" rx="2" fill="#d3c8ac" stroke="#fff" strokeWidth="1.1"/><path d="M65 79H86V102H65Z" fill="#b8a987" stroke="#fff"/><rect x="35" y="9" width="28" height="34" rx="2" fill="#42725f"/><rect x="18" y="57" width="13" height="15" rx="2" fill="#b07c56"/><rect x="74" y="8" width="16" height="12" rx="2" fill="#806147"/><rect x="79" y="28" width="10" height="20" rx="2" fill="#806147"/><circle cx={50+pose.x*16} cy={5+(pose.z+2.3)*16} r="4.1" fill="#fff" stroke="#1e563e" strokeWidth="1.8"/><path d={"M"+(50+pose.x*16)+" "+(5+(pose.z+2.3)*16)+" l"+(-Math.sin(pose.yaw)*8)+" "+(-Math.cos(pose.yaw)*8)} stroke="#fff" strokeWidth="2.5" strokeLinecap="round"/></svg><small>YOU ARE HERE</small></div><div className="walk-hint"><MousePointer2 size={14}/> Drag to look · Click objects</div></div>
     <div className="walk-dpad" aria-label="Walk controls"><button type="button" aria-label="Walk forward" {...hold('w')}><ArrowUp/></button><button type="button" aria-label="Turn left" {...hold('q')}><ArrowLeft/></button><button type="button" aria-label="Walk backward" {...hold('s')}><ArrowDown/></button><button type="button" aria-label="Turn right" {...hold('e')}><ArrowRight/></button></div></>}
   </div>
   <aside className="walk-panel"><div className="walk-panel-title"><span>GUIDED VISIT</span><span>{walking?'WALKING…':visited?'IN THE ROOM':'AT ENTRY'}</span></div>
    <div className="walk-stop-grid">{spots.map(spot=><button type="button" key={spot.id} disabled={status!=='ready'} onClick={()=>controller.current?.walkTo(spot.id)}><Footprints size={16}/>{spot.label}</button>)}</div>
    <button type="button" className="text-btn walk-reset" onClick={()=>controller.current?.reset()} disabled={status!=='ready'}><RotateCcw size={15}/> Return to entrance</button>
    <div className="walk-inspect"><span className="walk-panel-title"><Info size={16}/> ROOM DETAILS</span>
     {selected?<><strong>{selected.label}</strong><p>{selected.description}</p><small>{selected.detail}</small><button type="button" className="text-btn" onClick={()=>setSelected(null)}>Close details</button></>:<p>Click a furnishing inside the rendered room or select an item below for its details.</p>}
     <div className="walk-items">{furniture.map(f=><button type="button" key={f.id} aria-pressed={selected?.id===f.id} onClick={()=>setSelected(f)}>{f.label}</button>)}</div>
    </div><p className="walk-keyguide"><b>W A S D</b> move · <b>← →</b> look · Drag on touch screens</p>
   </aside>
 </div>
}
function findPath(from,to,allowed){
 const step=.12,originX=-2.5,originZ=-2.2,W=43,H=50;
 const clampGrid=(p)=>[clamp(Math.round((p.x-originX)/step),0,W-1),clamp(Math.round((p.z-originZ)/step),0,H-1)];
 const coord=(k)=>({x:originX+(k%W)*step,z:originZ+Math.floor(k/W)*step});
 const [sx,sz]=clampGrid(from),[tx,tz]=clampGrid(to),start=sz*W+sx,end=tz*W+tx;
 const queue=[start],parents=new Map([[start,-1]]);
 for(let i=0;i<queue.length;i++){
  const k=queue[i];if(k===end)break;const x=k%W,z=Math.floor(k/W);
  for(const [dx,dz] of [[0,-1],[1,0],[0,1],[-1,0]]){const nx=x+dx,nz=z+dz;if(nx<0||nx>=W||nz<0||nz>=H)continue;const n=nz*W+nx,p=coord(n);if(!parents.has(n)&&allowed(p.x,p.z)){parents.set(n,k);queue.push(n)}}
 }
 if(!parents.has(end))return null;
 let path=[],k=end;while(k!==start){path.push(coord(k));k=parents.get(k)}path.reverse();path.push({x:to.x,z:to.z});
 // Keep line segments only when there is capsule clearance throughout.
 const safe=(a,b)=>{const len=distance(a,b),count=Math.max(1,Math.ceil(len/.05));for(let n=1;n<=count;n++){const t=n/count;if(!allowed(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t))return false}return true};
 let out=[],last=from;for(let i=0;i<path.length;){let j=path.length-1;while(j>i&&!safe(last,path[j]))j--;if(!safe(last,path[j]))return null;out.push(path[j]);last=path[j];i=j+1}return out
}
function buildEntrance(scene){
 const wall=new THREE.MeshStandardMaterial({color:'#e8d9c1',roughness:.92}),trim=new THREE.MeshStandardMaterial({color:'#62513d',roughness:.7}),floor=new THREE.MeshStandardMaterial({color:'#af845d',roughness:.78});
 const b=(w,h,d,x,y,z,mat)=>{let o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;scene.add(o);return o};
 b(3.50,2.8,.14,-.85,1.4,2.37,wall);b(.42,2.8,.14,2.39,1.4,2.37,wall);b(1.28,.61,.14,1.54,2.495,2.37,wall);
 b(.075,2.2,.22,.91,1.10,2.38,trim);b(.075,2.2,.22,2.18,1.10,2.38,trim);b(1.34,.075,.22,1.545,2.20,2.38,trim);
 b(1.42,.06,1.56,1.54,-.035,3.08,floor);b(.10,2.8,1.56,.85,1.4,3.08,wall);b(.10,2.8,1.56,2.24,1.4,3.08,wall);b(1.42,2.8,.11,1.54,1.4,3.88,wall);b(1.42,.07,1.55,1.54,2.8,3.08,wall)
}
function addInteriorDetails(scene,model){
 const source=model.getObjectByName('Bed');let oak=null;
 source?.traverse(o=>{const materials=Array.isArray(o.material)?o.material:[o.material];for(const m of materials)if(m?.name==='Oak')oak=m});
 const timber=oak?.clone()||new THREE.MeshStandardMaterial({color:'#76553d',roughness:.65});
 timber.color.set('#77543c');
 // Vertical timber panels frame the headboard, with narrow gaps and warm textured oak.
 for(const side of [-1,1])for(let i=0;i<7;i++){
  const slat=new THREE.Mesh(new THREE.BoxGeometry(.065,2.52,.042),timber);
  slat.position.set(side*(1.62+i*.088),1.35,-2.257);slat.castShadow=true;slat.receiveShadow=true;scene.add(slat)
 }
 // Low-cost soft ambient contact shadows make furnishings read as grounded.
 const c=document.createElement('canvas');c.width=c.height=96;const ctx=c.getContext('2d');
 const grad=ctx.createRadialGradient(48,48,7,48,48,46);grad.addColorStop(0,'rgba(45,32,17,.35)');grad.addColorStop(.55,'rgba(45,32,17,.18)');grad.addColorStop(1,'rgba(45,32,17,0)');ctx.fillStyle=grad;ctx.fillRect(0,0,96,96);
 const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;
 const mat=new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,opacity:.82});
 for(const name of ['Bed','Bench','Lounge_Chair','Nightstand_L','Nightstand_R','Chest_Of_Drawers','Wardrobe','Plant']){
  const o=model.getObjectByName(name);if(!o)continue;const b=new THREE.Box3().setFromObject(o),s=b.getSize(new THREE.Vector3()),p=b.getCenter(new THREE.Vector3());
  const shadow=new THREE.Mesh(new THREE.PlaneGeometry(s.x+.4,s.z+.4),mat);shadow.rotation.x=-Math.PI/2;shadow.position.set(p.x,.027,p.z);shadow.renderOrder=2;scene.add(shadow);shadow.raycast=()=>{};
 }
}
function dispose(object){object.traverse(o=>{o.geometry?.dispose();const ms=Array.isArray(o.material)?o.material:[o.material];ms.filter(Boolean).forEach(m=>{Object.values(m).filter(v=>v?.isTexture).forEach(t=>t.dispose());m.dispose()})})}
