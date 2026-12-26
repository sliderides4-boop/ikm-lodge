import React,{useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';

const presets=[
 {eye:[.88,.58,1.19],look:[0,.03,0]},
 {eye:[-.70,.20,.94],look:[0,-.04,-.08]},
 {eye:[.89,.16,.84],look:[0,-.06,-.07]},
 {eye:[.12,.18,.55],look:[0,-.03,-.10]}
];
export default function LocalTour({selected,reset}){
 const container=useRef(null),rig=useRef(null),selection=useRef(selected);
 const [status,setStatus]=useState('loading');
 selection.current=selected;
 useEffect(()=>{
  let done=false,visible=true,renderer,env,pmrem,controls,observer,visibilityObserver,frame,gltf;
  const scene=new THREE.Scene();scene.background=new THREE.Color('#ede5d8');
  const camera=new THREE.PerspectiveCamera(44,1,.01,100);
  try {
   renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});
   renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.6));
   renderer.toneMapping=THREE.ACESFilmicToneMapping;
   renderer.toneMappingExposure=.84;
   renderer.domElement.setAttribute('aria-label','Interactive textured bedroom model');
   container.current.appendChild(renderer.domElement);
   controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.enablePan=true;
   controls.maxPolarAngle=Math.PI*.49;
   pmrem=new THREE.PMREMGenerator(renderer);
   const room=new RoomEnvironment();env=pmrem.fromScene(room,.04);room.dispose();
   scene.environment=env.texture;scene.environmentIntensity=.75;
   scene.add(new THREE.HemisphereLight(0xfff3e4,0xb1a28e,.9));
   const sun=new THREE.DirectionalLight(0xffefd5,1.2);sun.position.set(4,7,5);scene.add(sun);
   const resize=()=>{if(done||!container.current)return;const {clientWidth:w,clientHeight:h}=container.current;if(!h||!w)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()};
   observer=new ResizeObserver(resize);observer.observe(container.current);resize();
   visibilityObserver=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting});visibilityObserver.observe(container.current);
   function move(index,instant=false){
    if(!rig.current)return;const {center,size}=rig.current,{eye,look}=presets[index];
    const pos=center.clone().add(new THREE.Vector3(...eye).multiplyScalar(size));
    const target=center.clone().add(new THREE.Vector3(...look).multiplyScalar(size));
    if(instant||window.matchMedia('(prefers-reduced-motion: reduce)').matches){camera.position.copy(pos);controls.target.copy(target);rig.current.transition=null;controls.update()}
    else rig.current.transition={start:performance.now(),from:camera.position.clone(),fromTarget:controls.target.clone(),to:pos,target};
   }
   controls.addEventListener('start',()=>{if(rig.current)rig.current.transition=null});
   gltf=new GLTFLoader();
   gltf.load('/models/scandinavian-light-bedroom.glb',asset=>{
    if(done){dispose(asset.scene);return}
    const model=asset.scene;model.traverse(o=>{if(o.isLight)o.intensity*=.15}); for(const name of ["Ceiling","Door"]){const item=model.getObjectByName(name);if(item)item.visible=false;}scene.add(model);
    const box=new THREE.Box3().setFromObject(model), center=box.getCenter(new THREE.Vector3()),size=Math.max(...box.getSize(new THREE.Vector3()).toArray());
    camera.near=size*.005;camera.far=size*30;camera.updateProjectionMatrix();controls.minDistance=size*.16;controls.maxDistance=size*4;
    rig.current={center,size,move,transition:null};move(selection.current,true);setStatus('ready');
   },undefined,()=>{if(!done)setStatus('error')});
   function render(now){if(done)return;frame=requestAnimationFrame(render);if(!visible)return;const t=rig.current?.transition;if(t){let u=Math.min(1,(now-t.start)/1400);u=u*u*(3-2*u);camera.position.lerpVectors(t.from,t.to,u);controls.target.lerpVectors(t.fromTarget,t.target,u);if(u===1)rig.current.transition=null}controls.update();renderer.render(scene,camera)}
   frame=requestAnimationFrame(render);
  } catch {setStatus('error')}
  return()=>{done=true;cancelAnimationFrame(frame);observer?.disconnect();visibilityObserver?.disconnect();controls?.dispose();dispose(scene);env?.dispose();pmrem?.dispose();renderer?.dispose();renderer?.domElement.remove();rig.current=null}
 },[]);
 useEffect(()=>{rig.current?.move(selected)},[selected,reset]);
 return <div className="tour-local" ref={container} data-tour-state={status}>{status!=='ready'&&<div className="tour-loading" role="status">{status==='loading'?'Loading high-resolution room model…':<><span>3D graphics are unavailable on this device.</span><a href="https://vinish.dev/free-3d-models/premium-bedrooms" target="_blank" rel="noreferrer">View model and preview images ↗</a></>}</div>}</div>;
}
function dispose(object){object.traverse(o=>{o.geometry?.dispose();let ms=Array.isArray(o.material)?o.material:[o.material];ms.filter(Boolean).forEach(m=>{Object.values(m).filter(v=>v?.isTexture).forEach(t=>t.dispose());m.dispose()})})}
