import {pickSurface} from "./pick.js";
import { gpuBudget } from "./frame-budget.js";
import { buildLoaf, cutY, loaf } from "./model.js";
import {matrix} from "./motion.js";
import { buildCrumb } from "./crumb.js";
import { finished, stages } from "./bake.js";
import { program, prepareLoafMaterial, bindLoafMaterial, bakeGrainField, touchRenderer, uploadMesh } from "./gl.js";
import { vertex, fragment, fullscreen, haloVertex, halo, microscope } from "./shaders.js";

const skinDetail=[{rings:236,sides:76},{rings:400,sides:132},{}];

export async function createRenderer(canvas,invalidate) {
  const touch=touchRenderer();
  const gl=canvas.getContext("webgl2",{alpha:true,antialias:!touch || devicePixelRatio<2,powerPreference:"low-power"});
  if(!gl) throw Error("这个浏览器无法启用 WebGL 2。请检查浏览器图形加速设置。");
  const preview=program(gl,vertex,touch ? fragment.replace("#version 300 es","#version 300 es\n#define PREVIEW_GRAIN") : fragment);
  const glow=program(gl,haloVertex,halo);
  let inspection=touch ? null : preview, micro;
  await prepareLoafMaterial(gl,preview);
  if(touch){
    bakeGrainField(gl);
    gl.useProgram(preview.p);gl.uniform1i(preview.u.grainField,4);
    gl.activeTexture(gl.TEXTURE0);
  }
  const budget=gpuBudget(gl);
  const maxDimension=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  let stageIndex,skin,crumb;
  const skins=[];
  // Keep pinch, rotation and the background running while the detailed pore
  // walls are generated. Transfer the typed arrays without copying them.
  const pending=new Set();
  let worker, workerFailed=false;
  function stopWorker(){
    worker?.terminate();worker=null;pending.clear();
  }
  canvas.addEventListener("webglcontextlost",stopWorker,{once:true});
  function requestMesh(kind,level){
    if(!touch || workerFailed) return false;
    const key=kind==="crumb" ? kind : stageIndex+"/"+level;
    if(pending.has(key)) return true;
    try{
      if(!worker){
        worker=new Worker(new URL("./mesh-worker.js",import.meta.url),{type:"module"});
        worker.onmessage=({data})=>{
          pending.delete(data.key);
          if(gl.isContextLost()) return;
          if(data.kind==="crumb") crumb=uploadMesh(gl,data.mesh);
          else if(data.stage===stageIndex) skins[data.level]=uploadMesh(gl,data.mesh);
          invalidate();
        };
        worker.onerror=()=>{
          workerFailed=true;stopWorker();invalidate();
        };
      }
      worker.postMessage({key,kind,level,stage:stageIndex,detail:skinDetail[level]});
      pending.add(key);return true;
    }catch{
      workerFailed=true;stopWorker();return false;
    }
  }
  const target=gl.createFramebuffer(), tex=gl.createTexture(), depth=gl.createRenderbuffer();
  gl.bindTexture(gl.TEXTURE_2D,tex);
  for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,param,gl.LINEAR);
  for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);
  let tw=0,th=0;
  function allocate(w,h) {
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    if(w===tw && h===th) return;
    tw=w; th=h;
    gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error("无法创建放大视图。");
  }
  function render(view,state,frameHeight,staticFrame=false,interacting=false) {
    const dpr=Math.min((window.devicePixelRatio||1)*budget.begin(performance.now(),staticFrame),maxDimension/Math.max(1,canvas.clientWidth,canvas.clientHeight));
    const w=Math.max(1,Math.round(canvas.clientWidth*dpr)), h=Math.max(1,Math.round(canvas.clientHeight*dpr));
    if(state.stage!==stageIndex){
      for(const mesh of skins){
        if(!mesh) continue;
        gl.deleteVertexArray(mesh.vao); gl.deleteBuffer(mesh.vertices); gl.deleteBuffer(mesh.elements);
      }
      skins.length=0; stageIndex=state.stage;
    }
    // Use the full pore mesh when its extra samples resolve on screen.
    const lengthPixels=h*loaf.length*2**Math.min(view.zoom,5)/frameHeight;
    const overview=touch && !state.sliced && view.zoom<=.6;
    const level=overview ? 0 : state.sliced || lengthPixels>1200 ? 2 : 1;
    if(!skins[level] && (level===0 || !requestMesh("skin",level))){
      skins[level]=uploadMesh(gl,buildLoaf(stageIndex,skinDetail[level]));
    }
    if(!skins[level] && !skins[0]) skins[0]=uploadMesh(gl,buildLoaf(stageIndex,skinDetail[0]));
    skin=skins[level] || skins[0];
    if(state.sliced && !crumb && !requestMesh("crumb",0)) crumb=uploadMesh(gl,buildCrumb());
    const usePreview=overview || (touch && interacting && !state.sliced && view.zoom<=5);
    if(!usePreview && !inspection){
      inspection=program(gl,vertex,fragment);
      bindLoafMaterial(gl,inspection);
    }
    const body=usePreview ? preview : inspection;
    // Until the cap arrives, keep the intact loaf visible at the chosen angle.
    const sliced=state.sliced && !!crumb;
    if(canvas.width!==w || canvas.height!==h){ canvas.width=w; canvas.height=h; }
    const R=matrix(state.rotation);
    const baseZoom=Math.min(view.zoom,5), height=frameHeight*2**-baseZoom;
    const center=view.center;
    center[0]-=state.dx; center[1]-=state.dy;
    const projection=[2*h/(w*height),2/height];
    const deep=view.zoom>5;
    const sampleScale=2**(5-view.zoom);
    if(deep){
      allocate(w,h);
      // Only this central rectangle is sampled by the microscope. Include a
      // texel border for bilinear filtering and neighbouring gradient samples.
      const x=Math.max(0,Math.floor(w*(1-sampleScale)/2)-2);
      const y=Math.max(0,Math.floor(h*(1-sampleScale)/2)-2);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x,y,w-2*x,h-2*y);
    }else gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,w,h);
    gl.clearColor(0,0,0,0);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
    if(view.zoom<3){
      gl.useProgram(glow.p);
      gl.uniform2f(glow.u.viewport,w,h);
      gl.uniform2fv(glow.u.center,center);
      gl.uniform2fv(glow.u.projection,projection);
      const length=Math.hypot(R[3],R[4])||1;
      gl.uniform2f(glow.u.axis,R[3]/length,R[4]/length);
      gl.uniform1f(glow.u.span,(sliced?0:131)*length);
      gl.uniform1f(glow.u.radius,21);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
    if(!sliced) gl.enable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST); gl.useProgram(body.p); gl.bindVertexArray(skin.vao);
    gl.uniformMatrix3fv(body.u.rotation,false,R);
    gl.uniform2fv(body.u.projection,projection); gl.uniform2fv(body.u.center,center);
    gl.uniform1f(body.u.cutY,cutY); gl.uniform1f(body.u.crustMM,loaf.crust);
    gl.uniform1f(body.u.browned,stages[stageIndex].brown); gl.uniform1i(body.u.sliced,+sliced);
    gl.uniform1i(body.u.showFace,+(stageIndex===finished));
    gl.uniform1i(body.u.cap,0);
    gl.drawElements(gl.TRIANGLES,skin.count,skin.indexType,0);
    gl.disable(gl.CULL_FACE);
    if(sliced){
      gl.uniform1i(body.u.cap,1);
      gl.bindVertexArray(crumb.vao);
      gl.drawElements(gl.TRIANGLES,crumb.count,crumb.indexType,0);
    }
    if(!deep){gl.invalidateFramebuffer(gl.FRAMEBUFFER,[gl.DEPTH]);budget.end();return;}
    gl.disable(gl.SCISSOR_TEST);
    gl.invalidateFramebuffer(gl.FRAMEBUFFER,[gl.DEPTH_ATTACHMENT]);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    micro??=program(gl,fullscreen,microscope);
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(null); gl.useProgram(micro.p);
    gl.bindTexture(gl.TEXTURE_2D,tex); gl.uniform1i(micro.u.base,0);
    gl.uniform2f(micro.u.viewport,w,h); gl.uniform2f(micro.u.sampleCenter,.5,.5);
    gl.uniform1f(micro.u.sampleScale,sampleScale);
    gl.uniform1f(micro.u.strength,Math.min(1,(view.zoom-5)/2)*.40);
    const bands=[];
    const lowest=2*Math.floor((view.zoom-Math.log2(frameHeight))/2);
    for(let i=0;i<5;i++){
      const exp=lowest+i*2, freq=frameHeight*2**(exp-view.zoom);
      // Fade the entering and exiting band over a full octave.
      const weight=Math.min(1,Math.max(0,Math.log2(freq)+2),Math.max(0,(8-Math.log2(freq))/2));
      bands.push(view.phase(view.x,exp),view.phase(view.y,exp),freq,weight);
    }
    gl.uniform4fv(micro.u.bands,bands);
    gl.drawArrays(gl.TRIANGLES,0,3);
    budget.end();
  }
  // Exact orthographic pick only at grab time. Include the actual cavity walls
  // so orbiting a close-up holds even a point on the floor of a pore.
  render.pick=(x,y,state)=>{
    const m=matrix(state.rotation);
    const sliced=state.sliced && !!crumb;
    const shell=skin && pickSurface(skin.mesh,m,x,y,sliced ? cutY : Infinity);
    const cap=sliced && pickSurface(crumb.mesh,m,x,y);
    return cap && (!shell || cap.z>shell.z) ? cap.point : shell?.point ?? null;
  };
  return render;
}
