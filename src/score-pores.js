import { hash } from "./bake.js";

// Signed field of gas cells under the exposed surface. Depth increases into
// the loaf. Off-centre intersections leave a narrow mouth over a wider void.
const depths = [0, .18, .40, .70, 1.05, 1.52, 2.08, 2.9];
const families = [
  {spacing:4.2, fill:.31, seed:389},
  {spacing:8.7, fill:.31, seed:997},
  {spacing:12.3, fill:.095, seed:1711},
];

function sampleColumn(field, vertex, count, arc, y, exposure) {
  for (const {spacing, fill, seed} of families) {
    const col=Math.floor(arc/spacing), row=Math.floor(y/spacing);
    for (let j=row-1;j<=row+1;j++) for(let i=col-1;i<=col+1;i++) {
      const key=Math.imul(i,73856093)^Math.imul(j,19349663)^seed;
      const patch=hash(Math.imul(Math.floor(i/3),19349663)^Math.imul(Math.floor(j/3),83492791)^seed);
      if(hash(key)>fill*(.12+1.32*patch*patch)) continue;
      const x=arc-(i+.12+.76*hash(key+1))*spacing;
      const v=y-(j+.12+.76*hash(key+2))*spacing;
      const r=Math.min(1.12,spacing*.102)*(.57+.43*hash(key+3));
      const rx=r*(.92+.48*hash(key+4)), ry=r*(.65+.45*hash(key+5));
      const rz=r*(.65+.58*hash(key+6));
      if(Math.abs(v)>ry || Math.abs(x)>rx+ry*.6+rz*.5) continue;
      const beneath=rz*(.32+.53*hash(key+7)), skew=hash(key+8)-.5, tilt=(hash(key+9)-.5)*.55;
      for(let l=0;l<depths.length;l++) {
        const d=depths[l], dx=(x+v*skew+(d-beneath)*tilt)/rx;
        const value=dx*dx+(v/ry)**2+((d-beneath)/rz)**2-1;
        // Intact skin and the lifted rim remain solid.
        const k=vertex+l*count;
        field[k]=Math.min(field[k],Math.max(value,(.82-exposure)*4));
      }
    }
  }
}

export function openScorePores(mesh) {
  const {vertices,indices}=mesh, stride=9, count=vertices.length/stride;
  const field=new Float32Array(count*depths.length).fill(1);
  const near=new Uint8Array(count);
  for(let i=0;i<count;i++){
    const p=i*stride, exposed=vertices[p+6];
    if(exposed<.80) continue;
    sampleColumn(field,i,count,vertices[p+8],vertices[p+1],exposed);
    for(let l=0;l<depths.length;l++) if(field[i+l*count]<0){near[i]=1;break;}
  }

  const extra=[], faces=[], normals=[], cache=new Map(), total=count*depths.length;
  function crossing(a,b) {
    const lo=Math.min(a,b), hi=Math.max(a,b), key=lo*total+hi;
    const found=cache.get(key);
    if(found!==undefined) return found;
    const t=field[a]/(field[a]-field[b]), u=1-t;
    const ia=(a%count)*stride, ib=(b%count)*stride;
    const da=depths[Math.floor(a/count)], db=depths[Math.floor(b/count)];
    for(let k=0;k<3;k++){
      extra.push(u*(vertices[ia+k]-da*vertices[ia+3+k])+t*(vertices[ib+k]-db*vertices[ib+3+k]));
    }
    for(let k=3;k<9;k++) extra.push(u*vertices[ia+k]+t*vertices[ib+k]);
    const depth=u*da+t*db;
    if(depth>0) extra[extra.length-2]=-depth;
    const index=count+normals.length/3;
    normals.push(0,0,0);
    cache.set(key,index);
    return index;
  }
  function wall(a,b,c,air){
    const i=(a-count)*stride,j=(b-count)*stride,k=(c-count)*stride;
    const x=extra[j]-extra[i],y=extra[j+1]-extra[i+1],z=extra[j+2]-extra[i+2];
    const X=extra[k]-extra[i],Y=extra[k+1]-extra[i+1],Z=extra[k+2]-extra[i+2];
    let nx=y*Z-z*Y,ny=z*X-x*Z,nz=x*Y-y*X;
    const v=(air%count)*stride,d=depths[Math.floor(air/count)];
    const dot=nx*(vertices[v]-d*vertices[v+3]-extra[i])
             +ny*(vertices[v+1]-d*vertices[v+4]-extra[i+1])
             +nz*(vertices[v+2]-d*vertices[v+5]-extra[i+2]);
    if(dot<0){nx=-nx;ny=-ny;nz=-nz;faces.push(a,c,b);}
    else faces.push(a,b,c);
    for(const id of [a,b,c]){
      const offset=(id-count)*3;
      normals[offset]+=nx;normals[offset+1]+=ny;normals[offset+2]+=nz;
    }
  }
  function tetrahedron(a,b,c,d){
    const empty=[],solid=[];
    for(const v of [a,b,c,d]) (field[v]<0?empty:solid).push(v);
    if(!empty.length || !solid.length) return;
    if(empty.length===2){
      const [p,q]=empty,[r,s]=solid;
      const a=crossing(p,r),b=crossing(q,r),c=crossing(q,s),d=crossing(p,s);
      wall(a,b,c,p);wall(a,c,d,p);
    } else {
      const tip=empty.length===1?empty[0]:solid[0];
      const [p,q,r]=empty.length===1?solid:empty;
      wall(crossing(tip,p),crossing(tip,q),crossing(tip,r),empty[0]);
    }
  }
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2];
    if(!near[a] && !near[b] && !near[c]){faces.push(a,b,c);continue;}
    // Clip the original triangle at the mouth; both meshes share the exact rim.
    const tri=[a,b,c], polygon=[];
    for(let k=0;k<3;k++){
      const v=tri[k], w=tri[(k+1)%3];
      if(field[v]>=0) polygon.push(v);
      if((field[v]<0)!==(field[w]<0)) polygon.push(crossing(v,w));
    }
    for(let k=1;k+1<polygon.length;k++) faces.push(polygon[0],polygon[k],polygon[k+1]);
    const [p,q,r]=tri.sort((x,y)=>x-y);
    // A consistent diagonal on each shared prism face prevents cracks.
    for(let l=0;l<depths.length-1;l++){
      const P=p+l*count,Q=q+l*count,R=r+l*count;
      if(field[P]>=0 && field[Q]>=0 && field[R]>=0 &&
         field[P+count]>=0 && field[Q+count]>=0 && field[R+count]>=0) continue;
      tetrahedron(P,Q,R,R+count);
      tetrahedron(P,Q,Q+count,R+count);
      tetrahedron(P,P+count,Q+count,R+count);
    }
  }
  for(let i=0;i<normals.length;i+=3){
    const j=i/3*stride, len=Math.hypot(normals[i],normals[i+1],normals[i+2]);
    if(len>0 && extra[j+7]<0){
      for(let k=0;k<3;k++) extra[j+k+3]=normals[i+k]/len;
    }
  }
  const joined=new Float32Array(vertices.length+extra.length);
  joined.set(vertices);joined.set(extra,vertices.length);
  return {vertices:joined,indices:new Uint32Array(faces),bodyCount:faces.length};
}
