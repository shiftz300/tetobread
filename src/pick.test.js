import {expect,test} from "bun:test";
import {pickSurface} from "./pick.js";

test("pick the nearest visible surface across mesh blocks and slice planes",()=>{
  const vertices=[],indices=[];
  for(let i=0;i<260;i++){
    const x=i<258 ? 20 : 0,z=i===259 ? 3 : 1;
    for(const [a,b] of [[-2,-2],[2,-2],[0,2]]){
      indices.push(vertices.length/9);
      vertices.push(x+a,b,z,0,0,1,0,0,0);
    }
  }
  const mesh={vertices:new Float32Array(vertices),indices:new Uint32Array(indices)};
  const front=[1,0,0,0,1,0,0,0,1],back=[-1,0,0,0,1,0,0,0,-1];
  expect(pickSurface(mesh,front,0,0).point).toEqual([0,0,3]);
  expect(pickSurface(mesh,back,0,0).point).toEqual([0,0,1]);
  expect(pickSurface(mesh,front,0,0,-1)).toBeNull();
  expect(pickSurface(mesh,front,0,2).point).toEqual([0,2,3]);
  expect(pickSurface(mesh,front,50,50)).toBeNull();
});
