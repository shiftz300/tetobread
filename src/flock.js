import {hash} from "./bake.js";
import {matrix,multiply,spin} from "./motion.js";

const tau=2*Math.PI, X=[1,0,0], Y=[0,1,0], Z=[0,0,1];
const between=(a,b)=>a+Math.random()*(b-a);
const sizes=[[.025,.065],[.085,.17],[.22,.36],[.46,.62]];
const groupSizes={ring:[.115,.17],sphere:[.145,.195],cube:[.20,.245]};

function shuffle(items){
  for(let i=items.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [items[i],items[j]]=[items[j],items[i]];
  }
  return items;
}

// Stable for the whole flight. The four shape parameters vary cross-section,
// bow, twist and axial stretch while leaving the ends sealed.
function recipe(){
  const seed=Math.floor(Math.random()*0x7fffffff);
  return {shape:[.78+.44*hash(seed),28*hash(seed+1)-14,1.05*hash(seed+2)-.525,22*hash(seed+3)-11],
    grain:65*hash(seed+4), toast:2*hash(seed+5)-1};
}

function flight(initial,group=false){
  const horizontal=Math.random()<.5, sign=Math.random()<.5 ? -1 : 1;
  // Allow the longest loaf to clear either screen edge before recycling.
  const margin=.38, distance=(1+2*margin)*sign;
  const start=sign>0 ? -margin : 1+margin;
  const axis=horizontal ? 0 : 1;
  const progress=initial ? (initial[axis]-start)/distance : 0;
  return {horizontal,start,distance,progress,initialProgress:progress,
    anchor:initial ? initial[1-axis] : between(.18,.82),
    slope:between(-.42,.42),wave:between(.025,.095),frequency:tau*between(.55,1.45),phase:between(0,tau),
    speed:group ? between(.008,.016) : between(.012,.046)};
}
function advance(f,dt,w,h){
  f.progress+=dt*f.speed*Math.min(w,h)/((f.horizontal?w:h)*Math.abs(f.distance));
  const t=f.progress, along=f.start+f.distance*t;
  const cross=f.anchor+(t-f.initialProgress)*f.slope+
    f.wave*(Math.sin(t*f.frequency+f.phase)-Math.sin(f.initialProgress*f.frequency+f.phase));
  return [((f.horizontal?along:cross)-.5)*w,((f.horizontal?cross:along)-.5)*h];
}
function loose(layer,initial){
  return {layer,route:flight(initial),recipe:recipe(),size:between(...sizes[layer]),
    light:between(.21,.28)+.048*layer,
    yaw:between(-1.5,1.5),roll:between(0,tau),tilt:between(-.65,.65),
    turn:between(-.17,.17),tumble:between(-.095,.095)};
}
function cubeMembers(){
  const members=[];
  const halfEdge=1/Math.sqrt(3); // All eight corners lie on the unit sphere.
  const orientations=[spin(Z,-Math.PI/2),spin(Y,0),spin(X,Math.PI/2)];
  for(let axis=0;axis<3;axis++){
    for(const side of [-1,1]) for(const level of [-1,1]){
      const point=[0,0,0];
      point[(axis+1)%3]=side*halfEdge;
      point[(axis+2)%3]=level*halfEdge;
      for(const half of [-.5,.5]){
        point[axis]=half*halfEdge;
        members.push({x:point[0],y:point[1],z:point[2],length:.64*halfEdge,recipe:recipe(),
          rotation:multiply(orientations[axis],spin(Y,between(-.7,.7)))});
      }
    }
  }
  return members;
}

function circularMembers(kind){
  const members=[];
  // Three intersecting great circles give the sphere readable meridians
  // even when one of them turns edge-on.
  const planes=kind==="ring" ? [spin(X,0)] :
    [spin(X,0),spin(X,Math.PI/2),spin(Z,Math.PI/2)];
  const count=kind==="ring" ? 10 : 8;
  for(const plane of planes){
    const m=matrix(plane);
    for(let i=0;i<count;i++){
      // A crossing of two meridians falls in a gap on both circles.
      const angle=tau*(i+.5)/count;
      const x=Math.cos(angle),z=Math.sin(angle);
      const tangent=multiply(spin(Y,-angle),spin(X,-Math.PI/2));
      const roll=spin(Y,between(-.6,.6));
      members.push({x:m[0]*x+m[6]*z,y:m[1]*x+m[7]*z,z:m[2]*x+m[8]*z,
        length:(kind==="ring" ? .72 : .66)*2*Math.sin(Math.PI/count),recipe:recipe(),
        rotation:multiply(plane,multiply(tangent,roll))});
    }
  }
  return members;
}

function formation(kind,initial){
  const cube=kind==="cube";
  const members=cube ? cubeMembers() : circularMembers(kind);
  const tilt=kind==="sphere" ? between(.15,.46) : between(.45,.77);
  const phase=cube ? between(.46,.98)+Math.floor(Math.random()*4)*Math.PI/2 : between(0,tau);
  return {kind,members,route:flight(initial,true),radius:between(...groupSizes[kind]),tilt,
    roll:between(-.44,.44),phase,speed:between(.12,.24)*(Math.random()<.5?-1:1)};
}

export function createFlock(w,h){
  const columns=w>h ? 6 : 3;
  const layers=shuffle([14,8,5,3].flatMap((count,layer)=>Array(count).fill(layer)));
  const singles=layers.map((layer,i)=>loose(layer,[
    (i%columns+between(.1,.9))/columns,(Math.floor(i/columns)+between(.1,.9))/(layers.length/columns)]));
  const corners=shuffle([[0,0],[0,1],[1,0],[1,1]]);
  const groups=["ring","sphere","cube"].map((kind,i)=>formation(kind,
    corners[i].map(side=>side ? between(.65,.83) : between(.17,.35))));

  // Orthographic depth lanes enclose the entire swept volume for any rotation.
  // Reserve the maximum size on respawn so concurrent paths never share space.
  let depthExtent=0;
  function reserve(halfWidth){
    const middle=depthExtent+halfWidth+.005;
    depthExtent=middle+halfWidth+.005;
    return middle;
  }
  const singleDepths=[],groupDepths=[];
  for(let layer=0;layer<sizes.length;layer++){
    for(let i=0;i<singles.length;i++){
      if(singles[i].layer===layer) singleDepths[i]=reserve(.69*sizes[layer][1]);
    }
    if(layer===1){
      for(const g of groups) groupDepths.push(reserve(1.36*groupSizes[g.kind][1]));
    }
  }
  return function step(dt,w,h,emit){
    const span=Math.min(w,h);
    for(let i=0;i<singles.length;i++){
      if(singles[i].route.progress>=1) singles[i]=loose(singles[i].layer);
      const a=singles[i], [x,y]=advance(a.route,dt,w,h);
      a.roll+=dt*a.tumble; a.yaw+=dt*a.turn;
      const rot=multiply(spin(Z,a.roll),multiply(spin(X,a.tilt),spin(Y,a.yaw)));
      emit(rot,x,y,singleDepths[i]*span,a.size*span,a.recipe,a.light);
    }
    for(let i=0;i<groups.length;i++){
      if(groups[i].route.progress>=1) groups[i]=formation(groups[i].kind);
      const g=groups[i], [cx,cy]=advance(g.route,dt,w,h);
      g.phase+=dt*g.speed;
      const tilt=g.tilt+.13*Math.sin(.48*g.phase);
      const rot=multiply(spin(Z,g.roll),multiply(spin(X,tilt),spin(Y,g.phase)));
      const m=matrix(rot),radius=g.radius*span;
      for(const b of g.members){
        const x=m[0]*b.x+m[3]*b.y+m[6]*b.z, y=m[1]*b.x+m[4]*b.y+m[7]*b.z;
        const z=m[2]*b.x+m[5]*b.y+m[8]*b.z;
        emit(multiply(rot,b.rotation),cx+radius*x,cy+radius*y,
          groupDepths[i]*span+radius*z,b.length*radius,b.recipe,.33+.105*z);
      }
    }
    return depthExtent*span;
  };
}
