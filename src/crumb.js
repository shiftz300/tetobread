import {hash} from "./bake.js";
import {cutY,loaf,rimAt} from "./model.js";

// Build only the volume exposed by the knife. The skin encloses the rest.
function gasCells() {
  const bins=new Map(), bin=3, slab=9;
  for(const [spacing,chance,seed] of [[loaf.cell*1.35,.80,37],[3.4,.54,83],[7.9,.33,319]]){
    for(let iy=-2;iy<slab/spacing+2;iy++) for(let iz=-Math.ceil(43/spacing);iz<=43/spacing;iz++)
      for(let ix=-Math.ceil(43/spacing);ix<=43/spacing;ix++){
        const key=(ix*73856093)^(iy*19349663)^(iz*83492791)^seed;
        if(hash(key)>chance) continue;
        const x=(ix+.12+.76*hash(key+1))*spacing;
        const z=(iz+.12+.76*hash(key+2))*spacing;
        const d=(iy+.1+.8*hash(key+3))*spacing;
        const r=spacing*(.30+.31*hash(key+4));
        const rx=r*(.85+.42*hash(key+5)), rz=r*(.67+.48*hash(key+6)), rd=r*(.8+.52*hash(key+7));
        if(d+rd<0 || d-rd>slab) continue;
        const cell={x,z,d,rx,rz,rd,skew:(hash(key+8)-.5)*.64};
        for(let bz=Math.floor((z-rz)/bin);bz<=Math.floor((z+rz)/bin);bz++)
          for(let bx=Math.floor((x-rx-rz*.32)/bin);bx<=Math.floor((x+rx+rz*.32)/bin);bx++){
            const id=bx+128*bz;
            if(!bins.has(id)) bins.set(id,[]);
            bins.get(id).push(cell);
          }
      }
  }
  return (x,z)=>bins.get(Math.floor(x/bin)+128*Math.floor(z/bin))??[];
}

// Marching tetrahedra gives the slice face and the pore walls a shared,
// watertight edge. Interior lighting and silhouettes then follow real normals.
export function buildCrumb(){
  const size=112, n=size+1, plane=n*n, layers=18, step=.52;
  const count=plane*layers, points=new Float32Array(count*3), field=new Float32Array(count);
  const rimDepth=new Float32Array(plane);
  const candidates=gasCells();
  const outline=Array.from({length:1025},(_,i)=>rimAt(-Math.PI+i*Math.PI/512));
  for(let j=0;j<n;j++) for(let i=0;i<n;i++){
    const a=i*2/size-1, b=j*2/size-1;
    const u=a*Math.sqrt(1-b*b/2), v=b*Math.sqrt(1-a*a/2);
    const r=Math.hypot(u,v), angle=(Math.atan2(u,v)+Math.PI)*512/Math.PI;
    const k=Math.min(1023,Math.floor(angle)), f=angle-k;
    const rimX=outline[k][0]*(1-f)+outline[k+1][0]*f;
    const rimZ=outline[k][2]*(1-f)+outline[k+1][2]*f;
    const x=r*rimX,z=r*rimZ, column=j*n+i;
    const clearance=(1-r)*Math.hypot(rimX,rimZ);
    rimDepth[column]=clearance;
    const cells=clearance>loaf.crust-.35 ? candidates(x,z) : [];
    for(let l=0;l<layers;l++){
      const key=l*plane+column, d=(l-.5)*step;
      points.set([x,cutY-d,z],key*3);
      // Positive is solid. A thin outer shell and solid back stop bound the slab.
      let solid=2;
      for(const c of cells){
        const dz=z-c.z, dx=(x-c.x+c.skew*dz)/c.rx, dy=(d-c.d)/c.rd;
        const q=dx*dx+dy*dy+(dz/c.rz)**2;
        solid=Math.min(solid,(q-1)*Math.min(c.rx,c.rz,c.rd)*.5);
      }
      field[key]=Math.min(d,Math.max(solid,loaf.crust-clearance,d-7.4));
    }
  }
  // Only pores connected to this slice can be seen.
  const queue=new Int32Array(count), seen=new Uint8Array(count);
  let head=0,tail=0;
  for(let i=0;i<plane;i++){queue[tail++]=i;seen[i]=1;}
  while(head<tail){
    const a=queue[head++];
    for(const b of [a-1,a+1,a-n,a+n,a-plane,a+plane]){
      if(b>=0 && b<count && !seen[b] && field[b]<=0){seen[b]=1;queue[tail++]=b;}
    }
  }
  for(let i=plane;i<count;i++) if(!seen[i] && field[i]<=0) field[i]=.01;
  const data=[], normal=[], indices=[], cache=new Map();
  function vertex(a,b) {
    const key=Math.min(a,b)*count+Math.max(a,b);
    const existing=cache.get(key);
    if(existing!==undefined) return existing;
    const t=field[a]/(field[a]-field[b]), idx=data.length/9;
    const value=axis=>points[3*a+axis]*(1-t)+points[3*b+axis]*t;
    const y=value(1), rim=(1-t)*rimDepth[a%plane]+t*rimDepth[b%plane];
    data.push(value(0),y,value(2),0,0,0,Math.max(0,cutY-y),rim,0);
    normal.push(0,0,0); cache.set(key,idx);return idx;
  }
  function face(a,b,c,air){
    const i=a*9,j=b*9,k=c*9;
    const x=data[j]-data[i],y=data[j+1]-data[i+1],z=data[j+2]-data[i+2];
    const X=data[k]-data[i],Y=data[k+1]-data[i+1],Z=data[k+2]-data[i+2];
    let nx=y*Z-z*Y,ny=z*X-x*Z,nz=x*Y-y*X;
    if(nx*(points[air*3]-data[i])+ny*(points[air*3+1]-data[i+1])+nz*(points[air*3+2]-data[i+2])<0){
      nx=-nx;ny=-ny;nz=-nz;indices.push(a,c,b);
    }else indices.push(a,b,c);
    for(const m of [a,b,c]){normal[m*3]+=nx;normal[m*3+1]+=ny;normal[m*3+2]+=nz;}
  }
  const tets=[[0,1,3,7],[0,3,2,7],[0,2,6,7],[0,6,4,7],[0,4,5,7],[0,5,1,7]];
  for(let l=0;l<layers-1;l++) for(let j=0;j<size;j++) for(let i=0;i<size;i++){
    const a=l*plane+j*n+i;
    const corners=[a,a+1,a+n,a+n+1,a+plane,a+plane+1,a+plane+n,a+plane+n+1];
    if(corners.every(k=>field[k]>0)||corners.every(k=>field[k]<=0)) continue;
    for(const tet of tets){
      const inside=[],air=[];
      for(const c of tet)(field[corners[c]]>0?inside:air).push(corners[c]);
      if(!inside.length || !air.length) continue;
      if(inside.length===2){
        const [p,q]=inside,[r,s]=air;
        const a=vertex(p,r),b=vertex(q,r),c=vertex(q,s),d=vertex(p,s);
        face(a,b,c,r);face(a,c,d,s);
      }else{
        const [tip]=inside.length===1?inside:air;
        const [p,q,r]=inside.length===1?air:inside;
        face(vertex(tip,p),vertex(tip,q),vertex(tip,r),air[0]);
      }
    }
  }
  for(let i=0;i<normal.length;i+=3){
    const len=Math.hypot(normal[i],normal[i+1],normal[i+2])||1;
    data[i*3+3]=normal[i]/len; data[i*3+4]=normal[i+1]/len; data[i*3+5]=normal[i+2]/len;
  }
  return {vertices:new Float32Array(data),indices:new Uint32Array(indices)};
}
