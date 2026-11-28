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

export const fragment = `#version 300 es
precision highp float;
precision highp int;
in vec3 p,n,detail;
uniform mat3 rotation;
uniform float cutY, crustMM, browned, halfLength;
uniform sampler2D crustPhoto, crustNormal;
uniform int sliced, cap;
out vec4 color;
` + noise + `
struct Surface {
  vec3 albedo;
  float relief;
  vec2 slope;
  float powder;
};
Surface sampleSurface(vec2 uv, float tear, float ear){
  float cloud=fbm(uv*vec2(.042,.026));
  float grain=fbm(uv*1.65);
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
  vec2 slopeA=(texture(crustNormal,tile).rg*2.-1.)*vec2(1.,-1.)*(1.-2.*mod(floor(tile),2.));
  vec2 slopeB=(texture(crustNormal,alternate).rg*2.-1.)*vec2(1.,-1.)*(1.-2.*mod(floor(alternate),2.));
  vec2 slope=mix(slopeA,transpose(grainTurn)*slopeB,blend);
  // On the freshly torn bank, patches of pale, frayed webbing bridge short
  // distances between amber flakes. Change fibre direction locally.
  vec2 softWarp=vec2(fbm(uv*.13+4.),fbm(uv*.17+37.))-.5;
  vec2 fabric=mat2(.94,.34,-.34,.94)*uv + 4.6*softWarp;
  float webPatch=smoothstep(.30,.70,fbm(fabric*.32));
  float fibre=fbm(fabric*vec2(1.1,2.8)+warp*.54);
  float web=smoothstep(.41,.67,fibre)*webPatch;
  float folded=fbm(fabric*vec2(.34,.51));
  vec3 lip=mix(vec3(.818,.577,.308),vec3(.979,.817,.567),folded);
  lip=mix(lip,vec3(1.,.924,.740),web*.54);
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
}

Surface blendSurface(Surface a, Surface b, float t){
  return Surface(mix(a.albedo,b.albedo,t),mix(a.relief,b.relief,t),
                 mix(a.slope,b.slope,t),mix(a.powder,b.powder,t));
}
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
  color=vec4(clamp(lit,0.,1.),1.);
}`;

export const fullscreen = `#version 300 es
void main(){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(p*2.-1.,0.,1.);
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
  float glow=exp(-max(d-radius,0.)*.155)*exp(-max(d-radius,0.)*.013);
  color=vec4(vec3(.10,.048,.013)*glow,1.);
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
  vec3 col=texture(base,clamp(sampleCenter+delta*sampleScale,0.,1.)).rgb;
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
  color=vec4(clamp(col*(1.+strength*relief),0.,1.),1.);
}`;
