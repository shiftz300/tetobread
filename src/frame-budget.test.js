import {expect,test} from "bun:test";
import {frameMS,nextDeadline,ResolutionBudget,gpuBudget} from "./frame-budget.js";

test("aim for 60 frames on fast displays and use every refresh on slow ones",()=>{
  for(const hz of [30,60,75,90,120,144]){
    let frames=0,deadline=0;
    for(let i=0;i<hz*10;i++){
      const now=i*1000/hz;
      if(now+.6<deadline) continue;
      deadline=nextDeadline(now,deadline);frames++;
    }
    expect(Math.abs(frames-10*Math.min(60,hz))).toBeLessThanOrEqual(1);
  }
});

test("isolated peaks keep native resolution; persistent GPU load scales down and recovers",()=>{
  const b=new ResolutionBudget();
  for(let i=0;i<60;i++) b.sample(i%3===0 ? 90 : 4);
  expect(b.scale).toBe(1);
  for(let i=0;i<60;i++) b.sample(25,250);
  expect(b.scale).toBe(1);
  for(let i=0;i<12;i++) b.sample(i%6===1 ? 12 : 24);
  expect(b.scale).toBeCloseTo(.85);
  for(let i=0;i<24;i++) b.sample(6);
  expect(b.scale).toBe(1);
});

test("slow refresh without GPU timer queries does not trigger downscaling",()=>{
  let blocked=false;
  const gl={TIMEOUT_EXPIRED:1,WAIT_FAILED:2,getExtension:()=>null,fenceSync:()=>({}),deleteSync(){},
    clientWaitSync(){return blocked?1:0}};
  const budget=gpuBudget(gl);
  let now=0;
  function sampleFrames(count){
    let scale;
    for(let i=0;i<count;i++){
      now+=2*frameMS;
      scale=budget.begin(now);budget.end();
    }
    return scale;
  }
  expect(sampleFrames(180)).toBe(1);
  // A fence that is still outstanding a full refresh later is GPU backlog.
  const poll=gl.clientWaitSync;
  gl.clientWaitSync=()=>{blocked=!blocked;return poll()};
  expect(sampleFrames(180)).toBeLessThan(1);
});
