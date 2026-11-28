import { gpuBudget } from "./frame-budget.js";
import { buildLoaf, cutY, loaf } from "./model.js";
import {matrix} from "./motion.js";
import { buildCrumb } from "./crumb.js";
import { finished, stages } from "./bake.js";
import { program, prepareLoafMaterial, uploadMesh } from "./gl.js";
import { vertex, fragment, fullscreen, haloVertex, halo, microscope } from "./shaders.js";

export async function createRenderer(canvas) {
  const gl=canvas.getContext("webgl2",{alpha:true,antialias:true,powerPreference:"low-power"});
  if(!gl) throw Error("这个浏览器无法启用 WebGL 2。请检查浏览器图形加速设置。");
  const body=program(gl,vertex,fragment), glow=program(gl,haloVertex,halo), micro=program(gl,fullscreen,microscope);
  await prepareLoafMaterial(gl,body);
  const budget=gpuBudget(gl);
  const maxDimension=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  let stageIndex,skin,crumb;
  const skins=[];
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
  function render(view,state,frameHeight,staticFrame=false) {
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
    const level=state.sliced || lengthPixels>1200 ? 1 : 0;
    if(!skins[level]) skins[level]=uploadMesh(gl,buildLoaf(stageIndex,level ? {} : {rings:400,sides:132}));
    skin=skins[level];
    if(state.sliced && !crumb) crumb=uploadMesh(gl,buildCrumb());
    if(canvas.width!==w || canvas.height!==h){ canvas.width=w; canvas.height=h; }
    const R=matrix(state.rotation);
    const baseZoom=Math.min(view.zoom,5), height=frameHeight*2**-baseZoom;
    const center=view.center;
    center[0]-=state.dx; center[1]-=state.dy;
    const projection=[2*h/(w*height),2/height];
    const deep=view.zoom>5;
    if(deep) allocate(w,h);
    else gl.bindFramebuffer(gl.FRAMEBUFFER,null);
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
      gl.uniform1f(glow.u.span,(state.sliced?0:131)*length);
      gl.uniform1f(glow.u.radius,21);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
    if(!state.sliced) gl.enable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST); gl.useProgram(body.p); gl.bindVertexArray(skin.vao);
    gl.uniformMatrix3fv(body.u.rotation,false,R);
    gl.uniform2fv(body.u.projection,projection); gl.uniform2fv(body.u.center,center);
    gl.uniform1f(body.u.cutY,cutY); gl.uniform1f(body.u.crustMM,loaf.crust);
    gl.uniform1f(body.u.browned,stages[stageIndex].brown); gl.uniform1i(body.u.sliced,+state.sliced);
    gl.uniform1i(body.u.showFace,+(stageIndex===finished));
    gl.uniform1i(body.u.cap,0);
    gl.drawElements(gl.TRIANGLES,skin.count,skin.indexType,0);
    gl.disable(gl.CULL_FACE);
    if(state.sliced){
      gl.uniform1i(body.u.cap,1);
      gl.bindVertexArray(crumb.vao);
      gl.drawElements(gl.TRIANGLES,crumb.count,crumb.indexType,0);
    }
    if(!deep){budget.end();return;}
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(null); gl.useProgram(micro.p);
    gl.bindTexture(gl.TEXTURE_2D,tex); gl.uniform1i(micro.u.base,0);
    gl.uniform2f(micro.u.viewport,w,h); gl.uniform2f(micro.u.sampleCenter,.5,.5);
    gl.uniform1f(micro.u.sampleScale,2**(5-view.zoom));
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
    let bestZ=-Infinity, point=null;
    for(const entry of state.sliced ? [skin,crumb] : [skin]){
      if(!entry) continue;
      const {vertices:v,indices}=entry.mesh;
      const projected=new Float32Array(v.length/9*2);
      for(let k=0,j=0;k<v.length;k+=9,j+=2){
        projected[j]=m[0]*v[k]+m[3]*v[k+1]+m[6]*v[k+2]-x;
        projected[j+1]=m[1]*v[k]+m[4]*v[k+1]+m[7]*v[k+2]-y;
      }
      for(let i=0;i<indices.length;i+=3){
        const a=indices[i],b=indices[i+1],c=indices[i+2];
        const ax=projected[2*a],bx=projected[2*b],cx=projected[2*c];
        if(Math.min(ax,bx,cx)>0 || Math.max(ax,bx,cx)<0) continue;
        const ay=projected[2*a+1],by=projected[2*b+1],cy=projected[2*c+1];
        if(Math.min(ay,by,cy)>0 || Math.max(ay,by,cy)<0) continue;
        const det=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
        if(Math.abs(det)<1e-12) continue;
        const u=(cx*ay-ax*cy)/det,w=(ax*by-bx*ay)/det,t=1-u-w;
        if(Math.min(t,u,w)<0) continue;
        const j=a*9,k=b*9,l=c*9;
        const py=t*v[j+1]+u*v[k+1]+w*v[l+1];
        if(state.sliced && entry===skin && py>cutY) continue;
        const px=t*v[j]+u*v[k]+w*v[l],pz=t*v[j+2]+u*v[k+2]+w*v[l+2];
        const z=m[2]*px+m[5]*py+m[8]*pz;
        if(z>bestZ){bestZ=z;point=[px,py,pz];}
      }
    }
    return point;
  };
  return render;
}
