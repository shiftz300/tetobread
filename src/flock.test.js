import {expect,test} from "bun:test";
import {createFlock} from "./flock.js";
import {matrix} from "./motion.js";

const clamp=(v,h)=>Math.max(-h,Math.min(h,v));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

// Minimum distance between the two finite long axes. The minimizer is either
// interior to both segments or at an endpoint of at least one of them.
function axisDistance(a,b,d){
  const u=a.axis,v=b.axis,uv=dot(u,v),du=dot(d,u),dv=dot(d,v);
  const distance=(s,t)=>Math.hypot(...d.map((n,i)=>n+s*u[i]-t*v[i]));
  let best=Infinity;
  for(const sign of [-1,1]){
    const s=sign*a.half,t=sign*b.half;
    best=Math.min(best,distance(s,clamp(dv+uv*s,b.half)),distance(clamp(uv*t-du,a.half),t));
  }
  if(1-uv*uv>1e-10){
    const s=(uv*dv-du)/(1-uv*uv),t=dv+uv*s;
    if(Math.abs(s)<a.half && Math.abs(t)<b.half) best=Math.min(best,distance(s,t));
  }
  return best;
}

test("all 88 swept loaf envelopes stay separated through rotation, resize and recycling",()=>{
  const step=createFlock(1200,720);
  let clearance=Infinity;
  for(let i=0;i<300;i++){
    const models=[];
    const [w,h]=i%2 ? [390,740] : [1200,720];
    const extent=step(i===0?0:2,w,h,(q,x,y,z,length)=>{
      const axis=matrix(q).slice(3,6);
      models.push({x,y,z,axis,half:length*.5,radius:length*.185});
    });
    expect(models).toHaveLength(88);
    for(const [j,a] of models.entries()){
      const bound=a.half+a.radius;
      clearance=Math.min(clearance,a.z-bound,extent-a.z-bound);
      for(let k=0;k<j;k++){
        const b=models[k], dz=a.z-b.z, reach=bound+b.half+b.radius;
        if(Math.abs(dz)>reach) continue;
        const dx=a.x-b.x,dy=a.y-b.y;
        if(dx*dx+dy*dy+dz*dz>reach*reach) continue;
        clearance=Math.min(clearance,axisDistance(a,b,[dx,dy,dz])-a.radius-b.radius);
      }
    }
  }
  expect(clearance).toBeGreaterThan(0);
});
