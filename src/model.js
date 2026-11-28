import { openScorePores } from "./score-pores.js";
import { blades, finished, halfLength, hash, outline, smooth, stages } from "./bake.js";
export const loaf={length:halfLength*2,crust:1.7,cell:.857};
export const cutY=76;
const tau=2*Math.PI;

// Interpolate the solved axial rows outside the inner angular loop.
function sectionAt(y,stage) {
  const u=Math.min(2*halfLength,Math.max(0,y+halfLength)), i=Math.floor(u);
  const a=stage.rows[i], b=stage.rows[Math.min(i+1,2*halfLength)], f=u-i;
  const cuts=stage.scored ? a.flatMap((s,k)=>{
    const interp=key=>s[key]+f*(b[k][key]-s[key]);
    const depth=interp("depth");
    if(depth<.05) return [];
    return [{track:interp("track"),depth, width:interp("width"), left:interp("left"),
      lift:interp("lift"),packing:interp("packing"),slope:blades[k].slope}];
  }) : [];
  const t=y/halfLength, shape=outline(y);
  return {cuts, radius:stage.radius*shape, bend:2.5*Math.sin(y*.021)+3.0*t*t-.8*t,shape};
}
// Shallow gas pockets intercepted by the opening form indentations in its
// floor. Their material coordinates stretch with the locally solved gap.
function pocketRelief(x,y,spacing,seed) {
  const ix=Math.floor(x/spacing), iy=Math.floor(y/spacing);
  let deepest=0;
  for(let j=iy-1;j<=iy+1;j++) for(let i=ix-1;i<=ix+1;i++){
    const key=(i*73856093)^(j*19349663)^seed;
    if(hash(key)<.42) continue;
    const dx=x/spacing-i-.12-.76*hash(key+1), dy=y/spacing-j-.12-.76*hash(key+2);
    const radius=.18+.31*hash(key+3);
    const u=(dx+dy*(hash(key+5)-.5)*.85)/(radius*(.82+.48*hash(key+6)));
    const v=dy/(radius*(.64+.68*hash(key+7)));
    const bowl=Math.max(0,1-u*u-v*v);
    deepest=Math.max(deepest,spacing*radius*(.38+.32*hash(key+8))*bowl*bowl);
  }
  return deepest;
}
function point(y,a,row) {
  const {cuts,radius,bend,shape}=row;
  const arc=a*radius, sin=Math.sin(a), cos=Math.cos(a);
  let rise=0, curl=0, exposed=0, toasted=0;
  for(const s of cuts){
    const x=arc-s.track, fromLip=x+s.left, span=s.width;
    if(Math.abs(x)>span+18) continue;
    if(span<.35){
      rise-=Math.min(s.depth,2.2)*Math.exp(-(x*x)/1.25);
      toasted=Math.max(toasted,Math.exp(-(x*x)/1.25));
      continue;
    }
    const right=span-fromLip, h=Math.min(1,span/5);
    const inside=smooth(-.4,1.0,fromLip)*smooth(-.5,1.2,right);
    const u=Math.min(1,Math.max(0,fromLip/span));
    const flapWidth=Math.max(2.4,s.depth*1.6);
    // Dough underneath rises with the flap. The skin only peels free along
    // short, weakly attached stretches, with a bank of dough supporting it.
    const detached=smooth(.31,.75,s.packing);
    const lift=s.lift*(.17+.46*detached);
    const slopeWidth=2.1+lift*.84;
    const strip=fromLip<0 ? smooth(-flapWidth,0,fromLip) : 1-smooth(0,slopeWidth,fromLip);
    const bulge=4*u*(1-u)*inside;
    const shoulder=Math.exp(-((fromLip-1.1)**2)/(flapWidth*flapWidth));
    const tornBand=1-smooth(.09,.58,u);
    const stretch=1+Math.min(1.35,span/(s.depth*5+1));
    const materialX=fromLip/stretch+s.track;
    if(inside>.005){
      // Broken folds run a few millimetres across the opening, then rejoin
      // the dough. Only their isolated tips stand proud of the baked floor.
      const fold=pocketRelief(materialX+y*.32,y,4.7,615);
      const valley=pocketRelief(materialX,y,2.8,519);
      rise+=inside*h*(.87*fold-.32*valley)*(.23+.77*tornBand);
    }
    rise+=lift*strip+span*.089*bulge+h*shoulder*(.8+.72*detached);
    curl+=lift*.26*strip;
    const ragged=.10*Math.sin(y*.29+materialX*.71)+.07*Math.sin(y*.81-materialX*.54);
    const fresh=1-smooth(.20,.81,u+ragged);
    exposed=Math.max(exposed,inside*h*(.14+.86*fresh));
    toasted=Math.max(toasted,strip*h);

  }
  const irregular=shape*(.65*Math.cos(3*a+y*.032)+.36*Math.sin(5*a-y*.051)+.2*Math.sin(9*a+y*.11));
  const r=radius+irregular, side=cos>=0 ? .96 : .72*(1-.22*sin*sin);
  return [bend+sin*(r+rise)+cos*curl,y,cos*(r*side+rise)-sin*curl,exposed,toasted,arc];
}
export function rimAt(angle,y=cutY,stage=stages[finished]){
  return point(y,angle,sectionAt(y,stage));
}
export function buildLoaf(stageIndex=finished,{rings=850,sides=240,pores=true}={}) {
  const stage=stages[stageIndex], stride=9, columns=sides+1;
  const vertices=new Float32Array((rings+1)*columns*stride);
  const indices=new Uint32Array(rings*sides*6);
  const angles=Array.from({length:columns},(_,i)=>{
    const theta=(i/sides-.5)*tau;
    return theta-.71*Math.sin(theta);
  });
  let index=0;
  for(let j=0;j<=rings;j++){
    const t=2*j/rings-1;
    const y=halfLength*(17*t-t**17)/16, row=sectionAt(y,stage);
    for(let i=0;i<=sides;i++){
      // Concentrate samples on the scored crown and rounded ends.
      const p=point(y,angles[i],row), k=j*columns+i;
      const off=k*stride;
      vertices[off]=p[0]; vertices[off+1]=p[1]; vertices[off+2]=p[2];
      vertices[off+6]=p[3]; vertices[off+7]=p[4]; vertices[off+8]=p[5];
      if(i<sides && j<rings){
        indices[index++]=k; indices[index++]=k+1; indices[index++]=k+columns;
        indices[index++]=k+1; indices[index++]=k+columns+1; indices[index++]=k+columns;
      }
    }
  }
  for(let j=0;j<=rings;j++) for(let i=0;i<=sides;i++){
    const k=(j*columns+i)*stride;
    if(j===0 || j===rings){vertices[k+4]=j===0?-1:1;continue;}
    const left=(j*columns+(i+sides-1)%sides)*stride, right=(j*columns+(i+1)%sides)*stride;
    const lower=k-columns*stride,upper=k+columns*stride;
    const dx=vertices[right]-vertices[left], dz=vertices[right+2]-vertices[left+2];
    const dy=vertices[upper+1]-vertices[lower+1];
    const nx=-dz*dy, ny=dz*(vertices[upper]-vertices[lower])-dx*(vertices[upper+2]-vertices[lower+2]), nz=dx*dy;
    const len=Math.hypot(nx,ny,nz)||1;
    vertices[k+3]=nx/len; vertices[k+4]=ny/len; vertices[k+5]=nz/len;
  }
  const mesh={vertices,indices,bodyCount:indices.length};
  return pores && stage.scored && stage.brown>0 ? openScorePores(mesh) : mesh;
}
