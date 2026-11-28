export function multiply([x,y,z,w],[a,b,c,d]){
  const q=[w*a+x*d+y*c-z*b,w*b-x*c+y*d+z*a,w*c+x*b-y*a+z*d,w*d-x*a-y*b-z*c];
  const length=Math.hypot(...q);
  return q.map(v=>v/length);
}
export function spin(axis,angle){
  const s=Math.sin(angle*.5);
  return [axis[0]*s,axis[1]*s,axis[2]*s,Math.cos(angle*.5)];
}
export function matrix([x,y,z,w]){
  return [1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y),
    2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x),
    2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)];
}
// Screen-space yaw and pitch keep a horizontal middle drag free of roll.
export function orbitDelta(dx,dy,viewportSpan){
  const angle=Math.hypot(dx,dy)*Math.PI/Math.max(1,viewportSpan)*1.35;
  const length=Math.hypot(dx,dy);
  return length ? {axis:[dy/length,dx/length,0],angle} : null;
}

export function projectPoint(rotation, point){
  const m=matrix(rotation), [x,y,z]=point;
  return [m[0]*x+m[3]*y+m[6]*z,m[1]*x+m[4]*y+m[7]*z];
}
export class Wander {
  constructor(){this.reset();}
  reset(){this.x=this.y=this.vx=this.vy=this.tx=this.ty=this.time=0;}
  step(dt,rx,ry) {
    this.time-=dt;
    if(this.time<=0 || Math.hypot(this.tx-this.x,this.ty-this.y)<4){
      this.tx=(Math.random()*2-1)*rx; this.ty=(Math.random()*2-1)*ry;
      this.time=4+Math.random()*7;
    }
    // A damped steering force gives continuous velocity through a target change.
    this.vx+=((this.tx-this.x)*.18-this.vx*.82)*dt;
    this.vy+=((this.ty-this.y)*.18-this.vy*.82)*dt;
    const speed=Math.hypot(this.vx,this.vy);
    if(speed>22){this.vx*=22/speed;this.vy*=22/speed;}
    this.x+=this.vx*dt; this.y+=this.vy*dt;
  }
}
