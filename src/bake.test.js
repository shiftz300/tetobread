import {test, expect} from "bun:test";
import {halfLength, solveBake, stages} from "./bake.js";

test("proofing swells the intact loaf; scoring precedes opening",()=>{
  const [shaped,proof,scored,rising,baked]=stages;
  expect(proof.radius).toBeGreaterThan(shaped.radius);
  expect(scored.radius).toBe(proof.radius);
  for(const s of [shaped,proof,scored]) expect(s.rows.every(row=>row.every(c=>c.width===0))).toBe(true);
  for(let blade=0;blade<3;blade++){
    const peak=s=>Math.max(...s.rows.map(r=>r[blade].width));
    expect(peak(baked)).toBeGreaterThan(peak(rising));
    expect(peak(rising)).toBeGreaterThan(0);
  }
});
test("with no gas production or heating a scored loaf has no opening load",()=>{
  const baked=solveBake({gasGrowth:0,temperatureRise:0}).at(-1);
  expect(baked.rows.every(row=>row.every(c=>c.width===0))).toBe(true);
});
test("gas production increases opening, adjacent cuts compete for extension",()=>{
  const offset=halfLength+53;
  const control=stages.at(-1).rows[offset];
  const coldProof=solveBake({gasGrowth:0}).at(-1).rows[offset];
  const twoCuts=solveBake({active:[false,true,true]}).at(-1).rows[offset];
  expect(coldProof[1].width).toBeLessThan(control[1].width);
  expect(twoCuts[0].width).toBe(0);
  expect(twoCuts[1].width).toBeGreaterThan(control[1].width);
});
