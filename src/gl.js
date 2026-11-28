import { halfLength } from "./bake.js";

import {fullscreen,noiseTile} from "./shaders.js";

export const touchRenderer=()=>matchMedia("(pointer: coarse)").matches;

export function program(gl, vs, fs) {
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

async function loadTexture(gl,path,unit,wrap=gl.MIRRORED_REPEAT){
  const img=new Image();
  img.src=path;
  await img.decode();
  const texture=gl.createTexture();
  gl.activeTexture(gl.TEXTURE0+unit);
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,img);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,wrap);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,wrap);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  const filtering=gl.getExtension("EXT_texture_filter_anisotropic");
  if(filtering){
    const limit=gl.getParameter(filtering.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
    gl.texParameterf(gl.TEXTURE_2D,filtering.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,limit));
  }
}

export function bakeGrainField(gl){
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

export async function prepareLoafMaterial(gl,body) {
  await Promise.all([
    loadTexture(gl,"/assets/crust-color.jpg",1),
    loadTexture(gl,"/assets/crust-normal.jpg",2),
    loadTexture(gl,"/assets/teto-face.png",3,gl.CLAMP_TO_EDGE)
  ]);
  bindLoafMaterial(gl,body);
  gl.activeTexture(gl.TEXTURE0);
}

export function bindLoafMaterial(gl,body){
  gl.useProgram(body.p);
  gl.uniform1f(body.u.halfLength,halfLength);
  gl.uniform1i(body.u.crustPhoto,1);
  gl.uniform1i(body.u.crustNormal,2);
  gl.uniform1i(body.u.facePhoto,3);
}

export function uploadMesh(gl,mesh) {
  const vao=gl.createVertexArray(); gl.bindVertexArray(vao);
  const vertices=gl.createBuffer(), elements=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
  gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices,gl.STATIC_DRAW);
  for(let i=0;i<3;i++){gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i,3,gl.FLOAT,false,36,i*12);}
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements);
  const compact=mesh.vertices.length/9<=65536;
  const indices=compact ? new Uint16Array(mesh.indices) : mesh.indices;
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
  return {vao,vertices,elements,count:indices.length,indexType:compact?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT,mesh};
}
