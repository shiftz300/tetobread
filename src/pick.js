// Surface triangles are emitted in neighbouring rings (or adjacent crumb
// cells). Bound runs of them so a tap only visits nearby triangles.
const block=3*128;

export function buildPickBounds({vertices,indices}){
  const bounds=new Float64Array(6*Math.ceil(indices.length/block));
  for(let i=0;i<indices.length;i+=block){
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    const end=Math.min(i+block,indices.length);
    for(let j=i;j<end;j++){
      const k=9*indices[j];
      for(let axis=0;axis<3;axis++){
        const v=vertices[k+axis];
        lo[axis]=Math.min(lo[axis],v);hi[axis]=Math.max(hi[axis],v);
      }
    }
    const base=6*i/block;
    for(let axis=0;axis<3;axis++){
      bounds[base+axis]=(lo[axis]+hi[axis])*.5;
      bounds[base+3+axis]=(hi[axis]-lo[axis])*.5;
    }
  }
  return bounds;
}

export function pickSurface(mesh,m,x,y,maxY=Infinity){
  const {vertices:v,indices}=mesh;
  const boxes=mesh.bounds??=buildPickBounds(mesh);
  let hit=null,best=-Infinity;
  for(let b=0;b<boxes.length;b+=6){
    const cx=boxes[b],cy=boxes[b+1],cz=boxes[b+2];
    const hx=boxes[b+3],hy=boxes[b+4],hz=boxes[b+5];
    if(cy-hy>maxY) continue;
    if(Math.abs(m[0]*cx+m[3]*cy+m[6]*cz-x)>Math.abs(m[0])*hx+Math.abs(m[3])*hy+Math.abs(m[6])*hz+1e-8) continue;
    if(Math.abs(m[1]*cx+m[4]*cy+m[7]*cz-y)>Math.abs(m[1])*hx+Math.abs(m[4])*hy+Math.abs(m[7])*hz+1e-8) continue;
    const start=b/6*block,end=Math.min(start+block,indices.length);
    for(let i=start;i<end;i+=3){
      const a=9*indices[i],d=9*indices[i+1],c=9*indices[i+2];
      const ax=m[0]*v[a]+m[3]*v[a+1]+m[6]*v[a+2]-x, ay=m[1]*v[a]+m[4]*v[a+1]+m[7]*v[a+2]-y;
      const bx=m[0]*v[d]+m[3]*v[d+1]+m[6]*v[d+2]-x, by=m[1]*v[d]+m[4]*v[d+1]+m[7]*v[d+2]-y;
      const cx=m[0]*v[c]+m[3]*v[c+1]+m[6]*v[c+2]-x, cy=m[1]*v[c]+m[4]*v[c+1]+m[7]*v[c+2]-y;
      const det=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
      if(Math.abs(det)<1e-12) continue;
      const u=(cx*ay-ax*cy)/det,w=(ax*by-bx*ay)/det,t=1-u-w;
      if(Math.min(t,u,w)<0) continue;
      const py=t*v[a+1]+u*v[d+1]+w*v[c+1];
      if(py>maxY) continue;
      const px=t*v[a]+u*v[d]+w*v[c],pz=t*v[a+2]+u*v[d+2]+w*v[c+2];
      const z=m[2]*px+m[5]*py+m[8]*pz;
      if(z>best){best=z;hit={point:[px,py,pz],z};}
    }
  }
  return hit;
}
