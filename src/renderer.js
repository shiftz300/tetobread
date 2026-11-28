import { buildLoaf, cutY, loaf } from "./model.js";
import {matrix} from "./motion.js";
import { buildCrumb } from "./crumb.js";
import { finished, halfLength, stages } from "./bake.js";
import { vertex, fragment, fullscreen, halo, microscope } from "./shaders.js";

function program(gl, vs, fs) {
  const p=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]) {
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source); gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(p,shader); gl.deleteShader(shader);
  }
  gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  const uniforms={};
  for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++){
    const {name}=gl.getActiveUniform(p,i);
    uniforms[name.split("[")[0]]=gl.getUniformLocation(p,name);
  }
  return {p,u:uniforms};
}

async function loadCrustTile(gl,path,unit){
  const img=new Image();
  img.src=path;
  await img.decode();
  const texture=gl.createTexture();
  gl.activeTexture(gl.TEXTURE0+unit);
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,img);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.MIRRORED_REPEAT);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.MIRRORED_REPEAT);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  const filtering=gl.getExtension("EXT_texture_filter_anisotropic");
  if(filtering){
    const limit=gl.getParameter(filtering.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
    gl.texParameterf(gl.TEXTURE_2D,filtering.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,limit));
  }
}

export async function createRenderer(canvas) {
  const gl=canvas.getContext("webgl2",{alpha:false,antialias:true,powerPreference:"low-power"});
  if(!gl) throw Error("这个浏览器无法启用 WebGL 2。请检查浏览器图形加速设置。");
  const body=program(gl,vertex,fragment), glow=program(gl,fullscreen,halo), micro=program(gl,fullscreen,microscope);
  await Promise.all([loadCrustTile(gl,"/assets/crust-color.jpg",1),loadCrustTile(gl,"/assets/crust-normal.jpg",2)]);
  gl.useProgram(body.p);
  gl.uniform1f(body.u.halfLength,halfLength);
  gl.uniform1i(body.u.crustPhoto,1);
  gl.uniform1i(body.u.crustNormal,2);
  gl.activeTexture(gl.TEXTURE0);
  function upload(mesh) {
    const vao=gl.createVertexArray(); gl.bindVertexArray(vao);
    const vertices=gl.createBuffer(), elements=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
    gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices,gl.STATIC_DRAW);
    for(let i=0;i<3;i++){gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i,3,gl.FLOAT,false,36,i*12);}
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW);
    return {vao,vertices,elements,count:mesh.indices.length,mesh};
  }
  let stageIndex=finished, skin=upload(buildLoaf()), crumb;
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
  function render(view,state,frameHeight) {
    if(state.stage!==stageIndex){
      gl.deleteVertexArray(skin.vao); gl.deleteBuffer(skin.vertices); gl.deleteBuffer(skin.elements);
      stageIndex=state.stage; skin=upload(buildLoaf(stageIndex));
    }
    if(state.sliced && !crumb) crumb=upload(buildCrumb());
    const dpr=Math.min(window.devicePixelRatio || 1,1.75);
    const w=Math.max(1,Math.round(canvas.clientWidth*dpr)), h=Math.max(1,Math.round(canvas.clientHeight*dpr));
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
    gl.clearColor(0,0,0,1);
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
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    gl.enable(gl.DEPTH_TEST); gl.useProgram(body.p); gl.bindVertexArray(skin.vao);
    gl.uniformMatrix3fv(body.u.rotation,false,R);
    gl.uniform2fv(body.u.projection,projection); gl.uniform2fv(body.u.center,center);
    gl.uniform1f(body.u.cutY,cutY); gl.uniform1f(body.u.crustMM,loaf.crust);
    gl.uniform1f(body.u.browned,stages[stageIndex].brown); gl.uniform1i(body.u.sliced,+state.sliced);
    gl.uniform1i(body.u.cap,0);
    gl.drawElements(gl.TRIANGLES,skin.count,gl.UNSIGNED_INT,0);
    if(state.sliced){
      gl.uniform1i(body.u.cap,1);
      gl.bindVertexArray(crumb.vao);
      gl.drawElements(gl.TRIANGLES,crumb.count,gl.UNSIGNED_INT,0);
    }
    if(!deep) return;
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
