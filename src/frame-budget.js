// Keep the deadline on the 60 Hz timeline, including on 75/90/120/144 Hz displays.
export const frameMS=1000/60;
export function nextDeadline(now,deadline){
  return !deadline || now-deadline>frameMS ? now+frameMS : deadline+frameMS;
}

export class ResolutionBudget{
  scale=1;
  reset(){
    this.count=this.over=this.under=this.slowWindows=this.fastWindows=0;
  }
  constructor(){this.reset();}
  sample(ms,renderInterval=frameMS){
    // An occasional 20 ms redraw during input is cheap if the layer is idle
    // between draws. A continuously saturated GPU can also run below 30 Hz.
    if(ms>Math.max(frameMS,.75*renderInterval)) this.over++;
    if(ms<frameMS*.60) this.under++;
    if(++this.count<6) return;
    this.slowWindows=this.over>=5 ? this.slowWindows+1 : 0;
    this.fastWindows=this.under>=5 ? this.fastWindows+1 : 0;
    this.count=this.over=this.under=0;
    if(this.slowWindows>=2 || this.fastWindows>=4){
      const factor=this.slowWindows>=2 ? .85 : 1/.85;
      this.scale=Math.max(.5,Math.min(1,this.scale*factor));
      this.reset();
    }
  }
}

// Sample one draw every 250 ms without waiting for the GPU. On implementations
// without timers, a still-unsignalled fence is evidence of real queued GPU work.
const foreground={lastDraw:-Infinity,sampled:-Infinity,ms:0};
export function gpuBudget(gl){
  const ext=gl.getExtension("EXT_disjoint_timer_query_webgl2");
  const budget=new ResolutionBudget();
  const isForeground=gl.canvas?.id==="foreground";
  let pending=null,started=0,next=0,last=0,sampling=false,late=false;
  let interval=frameMS,sampledInterval=frameMS,early=false;
  let probe,pressureProbe;
  function discard(){
    if(pending){
      if(ext) gl.deleteQuery(pending);
      else gl.deleteSync(pending);
    }
    clearTimeout(probe);clearTimeout(pressureProbe);pending=null;late=false;early=false;
  }
  return {
    begin(now,staticFrame=false){
      if(staticFrame || !last || now-last>1000){
        discard();budget.reset();next=now+1000;
        if(staticFrame || !last) budget.scale=1;
      }
      if(isForeground){
        foreground.lastDraw=now;
        if(staticFrame) foreground.sampled=-Infinity;
      }
      interval=last && now-last<1000 ? interval*.8+(now-last)*.2 : frameMS;
      last=now;
      if(pending){
        if(ext){
          if(gl.getParameter(ext.GPU_DISJOINT_EXT)){discard();budget.reset();}
          else if(gl.getQueryParameter(pending,gl.QUERY_RESULT_AVAILABLE)){
            let ms=gl.getQueryParameter(pending,gl.QUERY_RESULT)/1e6;
            if(isForeground){
              foreground.ms=ms;foreground.sampled=started;
            }else if(sampledInterval>frameMS*1.18 && now-foreground.lastDraw<100 && now-foreground.sampled<500){
              // When both layers are drawing and deadlines are missed, count
              // the active foreground as well before reducing the background.
              ms+=foreground.ms;
            }
            budget.sample(ms,sampledInterval);discard();
          }
        }else{
          const status=gl.clientWaitSync(pending,0,0);
          if(status===gl.TIMEOUT_EXPIRED) late ||= now-started>=frameMS-.4;
          else{
            if(status!==gl.WAIT_FAILED){
              const elapsed=now-started;
              const quick=early || elapsed<=frameMS+2;
              budget.sample(late ? Math.max(elapsed,frameMS+1) : (quick ? 0 : frameMS),sampledInterval);
            }
            discard();
          }
        }
      }
      sampling=!pending && now>=next;
      if(sampling){
        started=now;sampledInterval=interval;next=now+250;
        if(ext){
          pending=gl.createQuery();sampling=!!pending;
          if(sampling) gl.beginQuery(ext.TIME_ELAPSED_EXT,pending);
        }
      }
      return budget.scale;
    },
    end(){
      if(!sampling) return;
      if(ext) gl.endQuery(ext.TIME_ELAPSED_EXT);
      else{
        pending=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
        // A mobile compositor can delay rAF until the GPU has already drained.
        // Probe *between* frames as well; a slow display with an idle GPU passes.
        if(pending){
          gl.flush?.();
          const threshold=Math.max(frameMS,.75*sampledInterval);
          pressureProbe=setTimeout(()=>{
            if(pending && performance.now()-started>=threshold &&
                gl.clientWaitSync(pending,0,0)===gl.TIMEOUT_EXPIRED) late=true;
          },Math.ceil(threshold+1));
        }
        // On a slow display, an early probe can also justify restoring resolution.
        if(pending && budget.scale<1){
          probe=setTimeout(()=>{
            if(!pending || performance.now()-started>=.60*frameMS) return;
            const status=gl.clientWaitSync(pending,0,0);
            early=status===gl.ALREADY_SIGNALED || status===gl.CONDITION_SATISFIED;
          },6);
        }
      }
      sampling=false;
    }
  };
}
