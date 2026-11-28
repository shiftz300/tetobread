export const vertex = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 marks;
uniform mat3 rotation;
uniform vec2 center, projection;
out vec3 p, n, detail;
void main() {
  p = position; n = normal; detail = marks;
  vec3 q = rotation * position;
  gl_Position = vec4((q.xy-center)*projection,-q.z/250.,1.);
}`;

const noise = `
float hash(vec2 p) {
  uvec2 k=uvec2(ivec2(floor(p)));
  uint v=k.x*1664525u+k.y*1013904223u+374761393u;
  v=(v^(v>>16u))*2246822519u;
  v=(v^(v>>13u))*3266489917u;
  return float(v^(v>>16u))*(1./4294967296.);
}
float noise(vec2 p) {
  vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float fbm(vec2 p) {
  mat2 rot=mat2(.8,-.6,.6,.8);
  float v=0., w=.55;
  for(int i=0;i<4;i++){v+=w*noise(p); p=rot*p*2.09+17.; w*=.5;}
  return v;
}
`;

// Bake the same material noise once for the small, moving background loaves.
// Crossfade the last four cells on each axis to make the mipmapped field tile.
export const noiseTile = `#version 300 es
precision highp float;
precision highp int;
out vec4 color;
`+noise+`
vec2 field(vec2 p){return vec2(fbm(p),noise(p));}
void main(){
  vec2 p=gl_FragCoord.xy/16., w=smoothstep(vec2(28.),vec2(32.),p);
  vec2 a=mix(field(p),field(p-vec2(32,0)),w.x);
  vec2 b=mix(field(p-vec2(0,32)),field(p-vec2(32)),w.x);
  color=vec4(mix(a,b,w.y),0.,1.);
}`;

export const fragment = `#version 300 es
precision highp float;
precision highp int;
#ifdef BAKE_CRUST
const vec3 n=vec3(.8,0.,.6), detail=vec3(0.), batchFinish=vec3(0.);
layout(location=1) out vec4 materialDetail;
#else
in vec3 p,n,detail;
#ifdef BACKGROUND_LOAVES
flat in mat3 rotation;
flat in vec3 batchFinish; // texture offset, toast, brightness
#else
uniform mat3 rotation;
#endif
#endif
uniform float cutY, crustMM, halfLength;
uniform sampler2D crustPhoto, crustNormal, facePhoto;
#ifdef BACKGROUND_LOAVES
const float browned=.99;
const int sliced=0,cap=0,showFace=1;
#else
uniform float browned;
uniform int sliced, cap, showFace;
#endif
layout(location=0) out vec4 color;
#ifdef BACKGROUND_LOAVES
uniform sampler2D crustAtlas,detailAtlas;
uniform bool useAtlas;
const vec2 atlasOrigin=vec2(-136.,-192.), atlasSpan=vec2(320.,416.);
#endif
#if defined(BACKGROUND_LOAVES) || defined(PREVIEW_GRAIN)
uniform sampler2D grainField;
float fbm(vec2 p){return texture(grainField,p/32.).r;}
float noise(vec2 p){return texture(grainField,p/32.).g;}
#else
` + noise + `
#endif
struct Surface {
  vec3 albedo;
  float relief;
  vec2 slope;
  float powder;
};
Surface sampleSurface(vec2 uv, float tear, float ear){
  #ifdef BACKGROUND_LOAVES
  uv+=vec2(batchFinish.x,batchFinish.x*.57);
  #endif
  #ifdef SMALL_LOAVES
  // At flock distances the scanned flecks supply the grain in a single chart.
  // Keep the scored banks lighter and the dark lip attached to the actual mesh.
  vec2 tile=uv/34.;
  vec3 scan=texture(crustPhoto,tile).rgb;
  float warmth=texture(crustPhoto,uv/107.,2.).g;
  vec3 crust=scan*mix(vec3(1.04,.97,.87),vec3(.81,.68,.55),warmth);
  crust=mix(crust,vec3(.566,.303,.125),.20*ear);
  vec3 lip=vec3(.90,.74,.52)+.35*(scan-.65);
  vec3 albedo=mix(crust,lip,tear);
  if(detail.y<0.) albedo=lip*(.78+.22*exp(detail.y));
  vec2 slope=(texture(crustNormal,tile).rg*2.-1.)*vec2(1.,-1.)*(1.-2.*mod(floor(tile),2.));
  return Surface(albedo*(1.+vec3(.07,.15,.21)*batchFinish.y),0.,slope,.18);
  #else
  #if defined(BACKGROUND_LOAVES) && !defined(BAKE_CRUST)
  if(useAtlas && tear==0. && ear==0. && detail.y>=0.){
    vec2 coord=(uv-atlasOrigin)/atlasSpan;
    vec4 crust=texture(crustAtlas,coord), micro=texture(detailAtlas,coord);
    vec3 tint=vec3(1.)+vec3(.07,.15,.21)*batchFinish.y;
    return Surface(crust.rgb*tint,micro.b/32.,micro.rg*2.-1.,micro.a);
  }
  #endif
  float cloud=fbm(uv*vec2(.042,.026));
  float grain=fbm(uv*1.65);
  if(cap==1 && detail.y>=crustMM+.22){
    float wallLight=.70+.30*exp(-detail.x*.82);
    vec3 crumb=mix(vec3(.90,.831,.691),vec3(1.,.945,.82),grain);
    return Surface(crumb*wallLight,.045*grain,vec2(0.),0.);
  }
  vec2 warp=vec2(noise(uv*.24),noise(uv*.27+7.));
  vec2 sweep=uv*vec2(.13,.051)+1.85*warp;
  // Different grain directions and sizes break up mirror repetition on long flanks.
  mat2 grainTurn=mat2(.8,.6,-.6,.8);
  vec2 tile=uv/34.+.028*warp;
  vec2 alternate=grainTurn*(uv/27.)+vec2(1.31,.74)+.023*warp;
  float blend=smoothstep(.38,.67,cloud+.09*(grain-.5));
  vec3 sampleA=texture(crustPhoto,tile).rgb, sampleB=texture(crustPhoto,alternate).rgb;
  vec3 scan=mix(sampleA,sampleB,blend);
  // Recover the vein and flake contrast lost in the overlap between swatches.
  vec3 localTone=mix(texture(crustPhoto,tile,3.).rgb,texture(crustPhoto,alternate,3.).rgb,blend);
  vec3 flecks=scan-localTone;
  scan+=flecks*(.12+.60*blend*(1.-blend));

  float crown=smoothstep(.03,.88,normalize(n).z);
  float hot=smoothstep(.20,.85,.60*cloud+.28*fbm(sweep*.54)+.12*crown+.18*ear);
  vec3 crust=scan*mix(vec3(1.052,.974,.88),vec3(.785,.634,.505),hot);
  // Flour catches the dry peaks. Let the photographed particles define its
  // edges, with intact golden skin showing between deposits.
  float dust=smoothstep(.50,.72,fbm(uv*vec2(.068,.034)+.36*warp)+.09*ear);
  float powder=dust*smoothstep(-.034,.091,dot(flecks,vec3(.25,.58,.17))+.04*(grain-.5));
  crust=mix(crust,vec3(.94,.846,.68),powder*.29);
  crust=mix(crust,vec3(.566,.303,.125),.20*ear);
  #ifdef BACKGROUND_LOAVES
  crust*=vec3(1.+.07*batchFinish.y,1.+.15*batchFinish.y,1.+.21*batchFinish.y);
  #endif
  vec2 slopeA=(texture(crustNormal,tile).rg*2.-1.)*vec2(1.,-1.)*(1.-2.*mod(floor(tile),2.));
  vec2 slopeB=(texture(crustNormal,alternate).rg*2.-1.)*vec2(1.,-1.)*(1.-2.*mod(floor(alternate),2.));
  vec2 slope=mix(slopeA,transpose(grainTurn)*slopeB,blend);
  // On the freshly torn bank, patches of pale, frayed webbing bridge short
  // distances between amber flakes. Change fibre direction locally.
  float folded=0., fibre=0., web=0.;
  vec3 lip=vec3(0.);
  if(tear>0. || detail.y<0.){
    vec2 softWarp=vec2(fbm(uv*.13+4.),fbm(uv*.17+37.))-.5;
    vec2 fabric=mat2(.94,.34,-.34,.94)*uv + 4.6*softWarp;
    float webPatch=smoothstep(.30,.70,fbm(fabric*.32));
    fibre=fbm(fabric*vec2(1.1,2.8)+warp*.54);
    web=smoothstep(.41,.67,fibre)*webPatch;
    folded=fbm(fabric*vec2(.34,.51));
    lip=mix(vec3(.818,.577,.308),vec3(.979,.817,.567),folded);
    lip=mix(lip,vec3(1.,.924,.740),web*.54);
  }
  vec3 albedo=mix(crust,lip,tear);
  // Retain the irregular dry flecks of the scan on the exposed, re-baked dough.
  float scanGrain=dot(scan,vec3(.299,.587,.114))-.68;
  albedo+=vec3(1.,.86,.67)*scanGrain*.43*tear;
  float relief=mix(.024*grain,folded*.09+fibre*.09+web*.095,tear);
  vec3 raw=mix(vec3(.86,.755,.565),vec3(.97,.891,.714),cloud);
  albedo=mix(raw,albedo,browned);
  if(cap==0 && detail.y<0.){
    float depth=-detail.y;
    float bounce=.78+.22*exp(-depth*1.12);
    albedo=mix(lip,vec3(.92,.784,.553),.30*(1.-exp(-depth*2.)))*bounce;
    relief*=.35;
  }
  if(cap==1){
    float rim=1.-smoothstep(crustMM-.23,crustMM+.22,detail.y);
    float depth=detail.x;
    float wallLight=.70+.30*exp(-depth*.82);
    vec3 crumbColor=mix(vec3(.90,.831,.691),vec3(1.,.945,.82),grain);
    albedo=mix(crumbColor*wallLight,crust,rim);
    relief=mix(.045*grain,relief,rim);
  }
  return Surface(albedo,relief,slope,powder);
  #endif
}

Surface blendSurface(Surface a, Surface b, float t){
  return Surface(mix(a.albedo,b.albedo,t),mix(a.relief,b.relief,t),
                 mix(a.slope,b.slope,t),mix(a.powder,b.powder,t));
}
#ifdef BAKE_CRUST
void main(){
  vec2 uv=atlasOrigin+gl_FragCoord.xy/2.5;
  Surface s=sampleSurface(uv,0.,0.);
  color=vec4(s.albedo,1.);
  materialDetail=vec4(.5+.5*s.slope,s.relief*32.,s.powder);
}
#else
void main(){
  if(sliced==1 && cap==0 && p.y>cutY) discard;
  float tear=detail.x, ear=max(detail.y,0.);
  vec3 N=normalize(rotation*n);
  vec3 tangent=cross(rotation*vec3(0,1,0),N);
  vec3 bitangent=cross(N,tangent);
  Surface skin;
  vec3 microNormal=vec3(0.);
  if(cap==1){
    skin=sampleSurface(p.xz,tear,ear);
  }else{
    // The longitudinal chart wraps at the back and collapses at each pole.
    // Cover those regions in object space and blend material samples, never UVs.
    float back=1.-smoothstep(-.82,-.22,p.z/max(length(p.xz),.001));
    float tip=smoothstep(.84,.965,abs(p.y)/halfLength);
    if(tip<1.){
      if(back<1.) skin=sampleSurface(vec2(detail.z,p.y),tear,ear);
      if(back>0.){
        Surface deck=sampleSurface(vec2(-p.x,p.y),tear,ear);
        if(back==1.) skin=deck;
        else skin=blendSurface(skin,deck,back);
      }
      microNormal=tangent*skin.slope.x+bitangent*skin.slope.y;
    }
    if(tip>0.){
      Surface end=sampleSurface(p.xz,tear,ear);
      vec3 endSlope=rotation*vec3(end.slope.x,0.,end.slope.y);
      endSlope-=N*dot(N,endSlope);
      microNormal=mix(microNormal,endSlope,tip);
      if(tip==1.) skin=end;
      else skin=blendSurface(skin,end,tip);
    }
  }
  vec3 albedo=skin.albedo;
  float relief=skin.relief, powder=skin.powder;
  // Surface-gradient bump perturbation in the tangent plane.
  vec3 q=rotation*p, ax=dFdx(q), ay=dFdy(q);
  vec3 sx=cross(ay,N), sy=cross(N,ax);
  float det=dot(ax,sx);
  vec3 grad=(sx*dFdx(relief)+sy*dFdy(relief))*sign(det)/max(abs(det),.000001);
  N=normalize(N-clamp(grad,vec3(-1.),vec3(1.))*.28);
  if(cap==0){
    N=normalize(N+microNormal*mix(.43-.13*powder,.17,tear)*browned);
  }
  vec3 light=normalize(vec3(-.57,.49,.76));
  float direct=max(0.,dot(N,light));
  float fill=max(0.,dot(N,normalize(vec3(.68,-.12,.6))));
  float edge=pow(1.-abs(N.z),4.);
  float spec=pow(max(dot(N,normalize(light+vec3(0,0,1))),0.),19.);
  if(cap==0) spec*=mix(.96-.70*powder,.64,tear);
  vec3 lit=albedo*(vec3(.48,.43,.37)+vec3(.59,.58,.55)*direct+.14*fill)
          + vec3(.027,.019,.012)*spec + vec3(.054,.033,.014)*edge;
  // Project the original photo in loaf coordinates, with its top toward +Y.
  if(showFace==1 && cap==0 && p.z>0.){
    vec2 face=(p.xy-vec2(.8,17.))/vec2(30.,-29.55);
    float radius=length(face);
    if(radius<1.){
      vec3 photo=texture(facePhoto,face*.5+.5).rgb;
      lit=mix(photo,lit,smoothstep(.70,1.,radius));
    }
  }
  #ifdef BACKGROUND_LOAVES
  lit*=batchFinish.z;
  #endif
  color=vec4(clamp(lit,0.,1.),1.);
}
#endif`;

export const fullscreen = `#version 300 es
void main(){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(p*2.-1.,0.,1.);
}`;

// Past this rectangle the warm halo is below one 8-bit framebuffer step.
export const haloVertex = `#version 300 es
uniform vec2 center,projection,axis;
uniform float span,radius;
void main(){
  vec2 corner=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  vec2 extent=abs(axis)*span+radius+32.;
  gl_Position=vec4((corner*extent-center)*projection,0.,1.);
}`;

export const halo = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 viewport, center, projection, axis;
uniform float span, radius;
out vec4 color;
void main(){
  vec2 p=(gl_FragCoord.xy/viewport*2.-1.)/projection+center;
  float along=clamp(dot(p,axis),-span,span);
  float d=length(p-axis*along);
  float glow=exp(-max(d-radius,0.)*.168);
  color=vec4(vec3(.10,.048,.013)*glow,.10*glow);
}`;

// At artistic scales use a local, rebased coordinate frame for every octave.
export const microscope = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D base;
uniform vec2 viewport, sampleCenter;
uniform float sampleScale, strength;
uniform vec4 bands[5];
out vec4 color;
`+noise+`
void main(){
  vec2 delta=gl_FragCoord.xy/viewport-.5;
  vec4 sampleColor=texture(base,clamp(sampleCenter+delta*sampleScale,0.,1.));
  float relief=0.;
  for(int i=0;i<5;i++){
    vec4 b=bands[i];
    vec2 coord=b.xy+delta*viewport/viewport.y*b.z;
    // Periodic integer seeds keep adjacent rebased tiles continuous.
    vec2 i0=floor(coord), f=fract(coord); f=f*f*(3.-2.*f);
    float v=mix(mix(hash(mod(i0,1024.)),hash(mod(i0+vec2(1,0),1024.)),f.x),
                mix(hash(mod(i0+vec2(0,1),1024.)),hash(mod(i0+1.,1024.)),f.x),f.y);
    relief+=(v-.5)*b.w;
  }
  color=vec4(clamp(sampleColor.rgb*(1.+strength*relief),0.,sampleColor.a),sampleColor.a);
}`;
