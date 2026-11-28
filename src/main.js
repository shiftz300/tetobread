import { createRenderer } from "./renderer.js";
import { View } from "./view.js";

import { finished, stageNames } from "./bake.js";
import { Wander, multiply, spin, orbitDelta, projectPoint } from "./motion.js";

const canvas=document.querySelector("canvas");
const status=document.querySelector("#status");
const view=new View();
const neutral=spin([0,0,1],-.018);
const state={rotation:neutral,dx:0,dy:0,sliced:false,stage:finished};
const wander=new Wander();
let angularVelocity=[0,0,0], orbitPivot=null;
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
const pointers=new Map();
let draw, frame=0, last=0, lastTap=null, wobble=0, pauseUntil=0;

let dirty=true, lost=false;

function frameHeight(){return Math.max(496,162*canvas.clientHeight/Math.max(1,canvas.clientWidth));}
function point(x,y) {
  const h=frameHeight(), factor=h/canvas.clientHeight;
  return [(x-canvas.clientWidth/2)*factor,(canvas.clientHeight/2-y)*factor];
}
function invalidate() {
  dirty=true;
  if(draw && !frame && !lost && !document.hidden) frame=requestAnimationFrame(paint);
}
function paint(now) {
  frame=0;
  const dt=last ? Math.min((now-last)/1000,.06) : 0; last=now;
  const free=!reduced.matches && !pointers.size;
  const canWander=free && !state.sliced && state.stage===finished && view.zoom<.6;
  const idle=canWander && now>pauseUntil;
  if(idle){
    const h=frameHeight()*2**-view.zoom, w=h*canvas.clientWidth/canvas.clientHeight;
    const m=state.rotation;
    const axisX=Math.abs(2*(m[0]*m[1]-m[2]*m[3]));
    const axisY=Math.abs(1-2*(m[0]*m[0]+m[2]*m[2]));
    wander.step(dt,Math.max(0,w*.44-175*axisX-33),Math.max(0,h*.46-175*axisY-28));
    state.dx=wander.x;state.dy=wander.y;
  }
  const speed=Math.hypot(...angularVelocity), coasting=free && speed>.018;
  if(coasting){
    rotateAroundPivot(spin(angularVelocity.map(v=>v/speed),speed*dt));
    angularVelocity=angularVelocity.map(v=>v*Math.exp(-2.25*dt));
  }
  if(dirty || idle || coasting || wobble>0){
    const pulse=wobble>0 ? Math.sin((1-wobble)*Math.PI*3)*wobble*.13 : 0;
    draw(view,{...state,rotation:multiply(spin([0,0,1],pulse),state.rotation)},frameHeight());
    dirty=false; wobble=Math.max(0,wobble-dt*1.55);
  }
  if(canWander || coasting || wobble>0) frame=requestAnimationFrame(paint);
}
function freeze() {
  angularVelocity=[0,0,0];
  pauseUntil=performance.now()+1400;
}
function reset() {
  view.reset(); wander.reset(); freeze();
  canvas.setAttribute("aria-label","可交互的三维法棍");
  Object.assign(state,{rotation:neutral,dx:0,dy:0,sliced:false,stage:finished});
  wobble=0; invalidate();
}
function section() {
  const opening=!state.sliced;
  reset(); state.sliced=opening;
  if(opening){
    state.rotation=multiply(spin([0,0,1],-.12),spin([1,0,0],1.12));
    view.zoomAt(1.42,0,0);
    view.move(0,62);
  }
  invalidate();
}
function zoomBy(amount,x=canvas.clientWidth/2,y=canvas.clientHeight/2) {
  freeze(); view.zoomAt(view.zoom+amount,...point(x,y)); invalidate();
}
canvas.addEventListener("wheel",e=>{
  e.preventDefault();
  const unit=e.deltaMode===1 ? 16 : e.deltaMode===2 ? canvas.clientHeight : 1;
  zoomBy(Math.max(-1,Math.min(1,-e.deltaY*unit*.0028)),e.clientX,e.clientY);
},{passive:false});
function pickPivot(x,y){
  if(view.zoom<=1 || !draw) return null;
  const [sx,sy]=point(x,y), [cx,cy]=view.center, scale=2**-view.zoom;
  const px=cx-state.dx,py=cy-state.dy;
  return draw.pick(px+sx*scale,py+sy*scale,state) ?? draw.pick(px,py,state);
}
function rotateAroundPivot(delta){
  const before=state.rotation;
  state.rotation=multiply(delta,before);
  if(orbitPivot){
    const a=projectPoint(before,orbitPivot),b=projectPoint(state.rotation,orbitPivot);
    view.x+=view.offset(b[0]-a[0],0);
    view.y+=view.offset(b[1]-a[1],0);
  }
}
const pair=()=>[...pointers.values()].slice(0,2);
function pinchMeasure() {
  const [a,b]=pair();
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)};
}
canvas.addEventListener("pointerdown",e=>{
  if(e.button<0 || e.button>2) return;
  e.preventDefault();
  canvas.focus({preventScroll:true}); canvas.setPointerCapture(e.pointerId); freeze();
  const pan=e.shiftKey || e.button===2;
  orbitPivot=pan || pointers.size ? null : pickPivot(e.clientX,e.clientY);
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,moved:false,pan,button:e.button,stamp:performance.now()});
  if(pointers.size>1) for(const p of pointers.values()){p.moved=true;p.pan=true;}
  invalidate();
});
canvas.addEventListener("auxclick",e=>{if(e.button===1) e.preventDefault();});
canvas.addEventListener("contextmenu",e=>e.preventDefault());
canvas.addEventListener("pointermove",e=>{
  const p=pointers.get(e.pointerId);
  if(!p) return;
  const before=pointers.size===2 ? pinchMeasure() : null;
  const dx=e.clientX-p.x, dy=e.clientY-p.y;
  p.x=e.clientX; p.y=e.clientY;
  p.moved ||= Math.hypot(p.x-p.startX,p.y-p.startY)>4;
  const scale=frameHeight()/canvas.clientHeight;
  if(before){
    const after=pinchMeasure();
    if(before.d>1 && after.d>1){
      view.move(-(after.x-before.x)*scale,(after.y-before.y)*scale);
      view.zoomAt(view.zoom+Math.log2(after.d/before.d),...point(after.x,after.y));
    }
  } else if(p.moved && !p.pan){
    const turn=orbitDelta(dx,dy,Math.min(canvas.clientHeight,canvas.clientWidth));
    if(turn){
      const now=performance.now(), dt=Math.max(.008,(now-p.stamp)/1000);
      rotateAroundPivot(spin(turn.axis,turn.angle));
      const gain=1-Math.exp(-dt/.038);
      angularVelocity=angularVelocity.map((v,k)=>v*(1-gain)+turn.axis[k]*Math.min(6,turn.angle/dt)*gain);
      p.stamp=now;
    }
  } else if(p.moved) view.move(-dx*scale,dy*scale);
  invalidate();
});
function release(e){
  const p=pointers.get(e.pointerId);
  if(!p) return;
  pointers.delete(e.pointerId);
  if(p.button===1 || performance.now()-p.stamp>110 || e.type==="pointercancel") angularVelocity=[0,0,0];
  if(e.type==="pointerup" && p.button===0 && !p.moved && !p.pan){
    if(lastTap && performance.now()-lastTap.t<340 && Math.hypot(p.x-lastTap.x,p.y-lastTap.y)<22){
      lastTap=null; section();
    } else {
      lastTap={x:p.x,y:p.y,t:performance.now()};
      if(!reduced.matches) wobble=1;
    }
  }
  pauseUntil=performance.now()+1200; invalidate();
}
for(const name of ["pointerup","pointercancel","lostpointercapture"]) canvas.addEventListener(name,release);
window.addEventListener("keydown",e=>{
  if(e.ctrlKey||e.metaKey||e.altKey) return;
  switch(e.key) {
    case "Home": case "Escape": reset(); break;
    case "c": case "C": section(); break;
    case "b": case "B": {
      const next=(state.stage+1)%stageNames.length;
      reset();state.stage=next;
      canvas.setAttribute("aria-label","三维法棍 · "+stageNames[next]);
      break;
    }
    case "+": case "=": zoomBy(.5); break;
    case "-": zoomBy(-.5); break;
    case "ArrowLeft": freeze(); state.rotation=multiply(spin([0,1,0],-.25),state.rotation); break;
    case "ArrowRight": freeze(); state.rotation=multiply(spin([0,1,0],.25),state.rotation); break;
    case "ArrowUp": freeze(); state.rotation=multiply(spin([1,0,0],.25),state.rotation); break;
    case "ArrowDown": freeze(); state.rotation=multiply(spin([1,0,0],-.25),state.rotation); break;
    default:return;
  }
  e.preventDefault(); invalidate();
});
async function start(){
  try {draw=await createRenderer(canvas); lost=false; status.textContent=""; invalidate();}
  catch(error){status.textContent=error.message; console.error(error);}
}
canvas.addEventListener("webglcontextlost",e=>{
  e.preventDefault(); lost=true; cancelAnimationFrame(frame); frame=0;
  status.textContent="图形设备正在恢复…";
});
canvas.addEventListener("webglcontextrestored",start);
document.addEventListener("visibilitychange",()=>{
  if(document.hidden){cancelAnimationFrame(frame);frame=0;last=0;}
  else if(draw) invalidate();
});
window.addEventListener("resize",()=>{if(draw) invalidate();});
reduced.addEventListener("change",()=>{if(draw){freeze();invalidate();}});
start();
