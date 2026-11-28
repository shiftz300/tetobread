import {gpuBudget,nextDeadline} from "./frame-budget.js";
import {finished} from "./bake.js";
import {matrix} from "./motion.js";
import {createFlock} from "./flock.js";
import {program,prepareLoafMaterial,uploadMesh} from "./gl.js";
import {buildLoaf,loaf} from "./model.js";
import {fragment,fullscreen,noiseTile} from "./shaders.js";

const crowdVertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 marks;
layout(location=3) in mat3 orientation;
layout(location=6) in vec4 placement;
layout(location=7) in vec4 dough;
layout(location=8) in vec3 finish;
uniform vec2 viewport;
uniform float halfLength,depthExtent;
out vec3 p,n,detail;
flat out mat3 rotation;
flat out vec3 batchFinish;
void main(){
  rotation=orientation;
  float t=position.y/halfLength, twist=t*dough.z;
  mat2 turn=mat2(cos(twist),sin(twist),-sin(twist),cos(twist));
  vec2 radial=turn*position.xz*dough.x;
  vec2 slope=(dough.z*vec2(-radial.y,radial.x)+vec2(-2.*dough.y*t,0.))/halfLength;
  vec2 crossNormal=turn*normal.xz/dough.x;
  float stretch=1.+dough.w*3.14159/halfLength*cos(3.14159*t);
  n=normalize(vec3(crossNormal.x,(normal.y-dot(crossNormal,slope))/stretch,crossNormal.y));
  vec3 local=vec3(radial.x+dough.y*(1.-t*t),position.y+dough.w*sin(3.14159*t),radial.y);
  vec3 world=placement.xyz+placement.w*rotation*local;
  gl_Position=vec4(world.xy*2./viewport,1.-2.*world.z/depthExtent,1.);
  p=position; detail=marks; batchFinish=finish;
}`;

// Pick tessellation by projected length. At large sizes the last tier uses
// the foreground mesh resolution and its open pore walls.
const lods=[
  {pixels:72,rings:22,sides:16,pores:false},
  {pixels:146,rings:34,sides:20,pores:false},
  {pixels:280,rings:56,sides:28,pores:false},
  {pixels:450,rings:92,sides:40,pores:true},
  {pixels:700,rings:148,sides:56,pores:true},
  {pixels:1050,rings:228,sides:84,pores:true},
  {pixels:1550,rings:356,sides:128,pores:true},
  {pixels:Infinity}
];

function bakeGrainField(gl){
  const shader=program(gl,fullscreen,noiseTile);
  const target=gl.createFramebuffer(), field=gl.createTexture();
  gl.activeTexture(gl.TEXTURE4);
  gl.bindTexture(gl.TEXTURE_2D,field);
  gl.texStorage2D(gl.TEXTURE_2D,10,gl.RG8,512,512);
  gl.bindFramebuffer(gl.FRAMEBUFFER,target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,field,0);
  gl.viewport(0,0,512,512);
  gl.useProgram(shader.p);
  gl.drawArrays(gl.TRIANGLES,0,3);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.deleteFramebuffer(target); gl.deleteProgram(shader.p);
}

// These bounds cover all three object-space charts including the per-loaf
// grain offset. Nearby loaves and the torn scores retain the analytic material.
function bakeIntactCrust(gl,bodySource){
  const bake=program(gl,fullscreen,bodySource.replace("#version 300 es","#version 300 es\n#define BAKE_CRUST"));
  gl.useProgram(bake.p);
  gl.uniform1i(bake.u.grainField,4);
  gl.uniform1i(bake.u.crustPhoto,1);
  gl.uniform1i(bake.u.crustNormal,2);
  const target=gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,target);
  const attachments=[gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1];
  const textures=attachments.map((attachment,i)=>{
    const texture=gl.createTexture();
    gl.activeTexture(gl.TEXTURE5+i);gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texStorage2D(gl.TEXTURE_2D,11,gl.RGBA8,800,1040);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,attachment,gl.TEXTURE_2D,texture,0);
    return texture;
  });
  gl.drawBuffers(attachments);
  const ready=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
  if(ready){
    gl.viewport(0,0,800,1040);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  textures.forEach((texture,i)=>{
    if(!ready){gl.deleteTexture(texture);return;}
    gl.activeTexture(gl.TEXTURE5+i);gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.generateMipmap(gl.TEXTURE_2D);
  });
  gl.deleteFramebuffer(target);gl.deleteProgram(bake.p);
  return ready;
}

async function crowdRenderer(gl){
  bakeGrainField(gl);
  const bodySource=fragment.replace('#version 300 es','#version 300 es\n#define BACKGROUND_LOAVES');
  const shader=program(gl,crowdVertex,bodySource);
  await prepareLoafMaterial(gl,shader);
  const atlasReady=bakeIntactCrust(gl,bodySource);
  gl.useProgram(shader.p);
  gl.uniform1i(shader.u.crustAtlas,atlasReady?5:4);gl.uniform1i(shader.u.detailAtlas,atlasReady?6:4);
  gl.uniform1i(shader.u.grainField,4);
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
  const budget=gpuBudget(gl);
  const meshes=[];
  const maxDimension=gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
  // Three matrix columns, placement, dough parameters and material finish.
  const widths=[3,3,3,4,4,3],floats=20;
  const batches=lods.map(()=>({data:new Float32Array(16*floats),used:0}));
  function meshAt(level){
    if(!meshes[level]){
      const mesh=uploadMesh(gl,buildLoaf(finished,lods[level]));
      gl.bindVertexArray(mesh.vao);
      const instances=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,instances);
      let offset=0;
      for(let i=0;i<widths.length;i++){
        const location=3+i;
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location,widths[i],gl.FLOAT,false,floats*4,offset*4);
        gl.vertexAttribDivisor(location,1);
        offset+=widths[i];
      }
      meshes[level]={vao:mesh.vao,count:mesh.count,instances,indexType:mesh.indexType};
    }
    return meshes[level];
  }
  return function render(step,dt,now){
    const c=gl.canvas,w=c.clientWidth,h=c.clientHeight;
    if(!w || !h) return;
    const scale=Math.min(devicePixelRatio*budget.begin(now),maxDimension/Math.max(w,h));
    const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
    if(c.width!==width || c.height!==height){c.width=width;c.height=height;}
    gl.viewport(0,0,width,height); gl.uniform2f(shader.u.viewport,w,h);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    for(const batch of batches) batch.used=0;
    const depthExtent=step(dt,w,h,(rot,x,y,z,length,recipe,light)=>{
      if(Math.abs(x)>w/2+length*.56 || Math.abs(y)>h/2+length*.56) return;
      // The cylinder's projected length shortens as its long axis turns
      // towards the camera. Keep enough samples across its cross-section.
      const rotation=matrix(rot);
      const pixels=length*scale*Math.sqrt(Math.max(.20,1.-rotation[5]*rotation[5]));
      const level=lods.findIndex(lod=>pixels<lod.pixels);
      const batch=batches[level],i=batch.used;
      if(i===batch.data.length){
        const larger=new Float32Array(2*i);larger.set(batch.data);batch.data=larger;
      }
      const data=batch.data;
      data.set(rotation,i);
      data[i+9]=x;data[i+10]=y;data[i+11]=z;data[i+12]=length/loaf.length;
      data.set(recipe.shape,i+13);
      data[i+17]=recipe.grain;data[i+18]=recipe.toast;data[i+19]=light;
      batch.used+=floats;
    });
    gl.uniform1f(shader.u.depthExtent,depthExtent);
    for(let level=0;level<batches.length;level++){
      const batch=batches[level];
      if(!batch.used) continue;
      const mesh=meshAt(level);
      gl.bindVertexArray(mesh.vao); gl.bindBuffer(gl.ARRAY_BUFFER,mesh.instances);
      gl.bufferData(gl.ARRAY_BUFFER,batch.data,gl.STREAM_DRAW,0,batch.used);
      gl.uniform1i(shader.u.useAtlas,+(atlasReady && level<5));
      gl.drawElementsInstanced(gl.TRIANGLES,mesh.count,mesh.indexType,0,batch.used/floats);
    }
    budget.end();
  };
}

export function startBackground(canvas){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:devicePixelRatio<2,powerPreference:'low-power'});
  if(!gl) return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const step=createFlock(canvas.clientWidth,canvas.clientHeight);
  let draw,frame=0,lastPaint=0,deadline=0;
  function wake(){
    if(!frame && draw && !document.hidden) frame=requestAnimationFrame(paint);
  }
  function paint(now){
    frame=0;
    if(!draw || document.hidden) return;
    if(reduced.matches || now+.6>=deadline){
      deadline=nextDeadline(now,deadline);
      const dt=lastPaint && !reduced.matches ? Math.min(.25,(now-lastPaint)/1000) : 0;
      draw(step,dt,performance.now());
      lastPaint=now;
    }
    if(!reduced.matches) wake();
  }
  function refresh(){
    deadline=lastPaint=0;wake();
  }
  async function initialize(){
    try{draw=await crowdRenderer(gl);refresh();}
    catch(error){if(!gl.isContextLost()) console.error(error);}
  }
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();cancelAnimationFrame(frame);frame=0;draw=null;
  });
  canvas.addEventListener('webglcontextrestored',initialize);
  document.addEventListener('visibilitychange',refresh);
  reduced.addEventListener('change',refresh);
  window.addEventListener('resize',refresh);
  initialize();
}
