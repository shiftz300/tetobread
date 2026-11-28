// Lengths in mm. Times, gas fraction, blade depth and mechanical coefficients
// are scenario inputs. The experimental constraints and sensitivity checks
// are documented in README.md.
export const halfLength = 177;
export const blades = [
  { y: 100, half: 70, x: -12, slope: .105, depth: 5.8, bevel: .50 },
  { y:   6, half: 84, x:  -2, slope: .320, depth: 6.9, bevel: .59 },
  { y: -93, half: 75, x:   5, slope: .312, depth: 6.4, bevel: .55 },
];
export const stageNames = ["整形", "醒发完成", "刚割包", "入炉膨胀", "定型出炉"];
export const finished = stageNames.length-1;
export function smooth(a,b,x) {
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)));
  return t*t*(3-2*t);
}
export function hash(n) {
  let v=Math.imul(n^(n>>>16),0x21f0aaad);
  v=Math.imul(v^(v>>>15),0x735a2d97);
  return ((v^(v>>>15))>>>0)/4294967296;
}
function grain(y,pitch,seed) {
  const cell=Math.floor(y/pitch), t=smooth(0,1,y/pitch-cell);
  return (1-t)*hash(cell+seed)+t*hash(cell+1+seed);
}
export function outline(y) {
  const t=y/halfLength;
  return Math.sqrt(Math.max(0,1-Math.abs(t)**9))*(1-.12*t*t+.021*Math.sin(y*.067));
}
export function solveBake({gasGrowth=.011, retainedVapour=1, temperatureRise=64, active=[true,true,true]}={}) {
  const samples=2*halfLength+1;
  const rows=Array.from({length:samples},(_,i)=>{
    const y=i-halfLength;
    return blades.map(({y:mid,half,x,slope,depth,bevel},k)=>{
      const v=(y-mid)/half, seed=400+k*1823;
      // A blade enters, travels under the skin and emerges. The intact
      // ligament and local gas-cell packing change its compliance along the cut.
      const entry=smooth(0,.37,1+v), exit=smooth(0,.53,1-v);
      const packing=.52*grain(y,24,seed)+.33*grain(y,9,seed+19)+.15*grain(y,3.8,seed+107);
      const d=active[k] ? depth*entry*exit*(.62+.75*packing)*(1-.14*v) : 0;
      return {track:x+slope*(y-mid)+1.3*(grain(y,21,seed+31)-.5),
        depth:d, packing, bevel, width:0, left:0, lift:0};
    });
  });
  const baseRadius=20.4, initialPhi=.38, dtProof=.25, proofMinutes=42;
  // Bubble radii grow as exp(k*t). The solid phase keeps its volume.
  const gasAt=t=>initialPhi*Math.exp(3*gasGrowth*t);
  const scale=t=>Math.sqrt(1-initialPhi+gasAt(t));
  let rest=1;
  const snapshots=[];
  const save=(radiusScale,temp,brown,scored)=>{
    if(brown>0){
      for(const row of rows) for(const s of row){
        const flap=s.depth/Math.tan(s.bevel);
        const angle=.59*(1-Math.exp(-s.width/(flap+1)));
        s.lift=flap*Math.sin(angle);
        s.left=.45*s.width+flap*(1-Math.cos(angle));
      }
    }
    snapshots.push({radius:baseRadius*radiusScale,temp,brown,scored,
      rows:rows.map(row=>row.map(s=>({...s})))});
  };
  save(1,29,0,false);
  for(let t=dtProof;t<=proofMinutes;t+=dtProof) rest+=(scale(t)-rest)*dtProof/24;
  const proof=scale(proofMinutes);
  save(proof,29,0,false);
  save(proof,29,0,true);
  // Warm, moist cell gas expands at approximately atmospheric total pressure.
  // Saturation pressure (kPa) is estimated with the Magnus relation.
  const vapour=T=>retainedVapour*.61094*Math.exp(17.625*T/(T+243.04));
  let radiusScale=proof;
  const dt=.025, next=new Float64Array(samples*3);
  const perimeters=Float64Array.from(rows,(_,i)=>2*Math.PI*baseRadius*outline(i-halfLength)*.91);
  for(let step=1;step<=320;step++) {
    const t=step*dt, temp=29+temperatureRise*(1-Math.exp(-t/4.8));
    const mobility=1-smooth(55,70,temp);
    const gasRatio=(temp+273.15)/302.15*(101.325-vapour(29))/(101.325-vapour(temp));
    const free=Math.sqrt(1-initialPhi+gasAt(proofMinutes)*gasRatio);
    radiusScale+=mobility*(free-radiusScale)*dt/.26;
    for(let i=0;i<samples;i++){
      const row=rows[i];
      const demand=perimeters[i]*(radiusScale-rest);
      const totalGap=row[0].width+row[1].width+row[2].width;
      const pull=demand-totalGap;
      for(let k=0;k<3;k++){
        const s=row[k], gap=s.width;
        if(s.depth<.08) {next[i*3+k]=0;continue;}
        const ligament=1.45/(s.depth*s.depth+.16);
        const resistance=ligament*gap*(1+(gap/(2.6*s.depth+.8))**2);
        const axial=(rows[i-1]?.[k].width??0)+(rows[i+1]?.[k].width??0)-2*gap;
        // Overdamped force balance. Neighbouring cuts share the same hoop
        // tension and neighbouring rows exchange axial tension.
        const trial=Math.max(0,gap+dt*mobility*(pull-resistance+8*axial)/.72);
        next[i*3+k]=Math.min(Math.max(0,demand),trial);
      }
    }
    for(let i=0;i<samples;i++) for(let k=0;k<3;k++){
      const s=rows[i][k];
      s.width=next[i*3+k];
    }
    if(step===72) save(radiusScale,temp,.18,true);
  }
  save(radiusScale,29+temperatureRise*(1-Math.exp(-8/4.8)),.99,true);
  return snapshots;
}
export const stages=solveBake();
