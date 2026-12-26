import React,{useState,lazy,Suspense} from 'react';
import {Box,ArrowUpRight,MousePointer2} from 'lucide-react';
const RoomWalk=lazy(()=>import('./room-walk.jsx'));
export const SAMPLE_MODEL='sample-bedroom';
export default function Tour(){
 const [started,setStarted]=useState(false);
 return <section className="tour-section" aria-label="Interactive sample room tour">
   <div className="tour-heading"><div><span className="eyebrow dark"><Box size={15}/> IMMERSIVE ROOM TOUR</span><h2>Look around before you book.</h2><p>Step inside a furnished concept bedroom at eye level. Walk around, explore and tap furnishings to learn more.</p></div><span className="tour-kicker"><MousePointer2 size={18}/> Walk · Look · Discover</span></div>
   {!started?<div className="walk-launch"><img src="/photos/tour.webp" alt="Illustrative sample bedroom"/><div><span className="tour-tag">FIRST-PERSON EXPERIENCE</span><h3>Step inside.</h3><p>A real-time 3D room with a fixed floor, natural camera movement and interactive furniture.</p><button type="button" className="primary tour-start" onClick={()=>setStarted(true)}><Box size={20}/> Launch 3D room tour <ArrowUpRight size={17}/></button></div></div>:<Suspense fallback={<div className="walk-preparing" role="status">Preparing immersive room…</div>}><RoomWalk/></Suspense>}
   <p className="fine tour-credit">Illustrative room only, not a scan or exact layout of any listed property. Adapted from “Scandinavian Light Bedroom” by <a href="https://vinish.dev/free-3d-models/premium-bedrooms" target="_blank" rel="noreferrer">vinish.dev</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. Recoloured materials, entrance geometry and first-person navigation by IKM Lodge.</p>
 </section>
}
