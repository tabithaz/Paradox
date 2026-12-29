import test from "node:test";
import assert from "node:assert/strict";
import { simulate, forkTimeline, checkpointEventCount, causalChain, summarize, demo } from "../src/engine.ts";

test("same seed and scenario produce byte-identical replay", () => {
  assert.deepEqual(simulate(demo), simulate(demo));
  assert.equal(summarize(simulate(demo).checkpoints.at(-1)!).converged, true);
});
test("partition drops packets and late deliveries cannot overwrite newer versions", () => {
  const result = simulate({...demo, actions:[
    {kind:"partition", at:0, from:"alpha", to:"beta"},
    {kind:"write", at:1, value:"A"}, {kind:"write", at:2, value:"B"},
  ]});
  assert.equal(result.events.filter(e => e.kind === "drop").length, 2);
  const beta = result.checkpoints.at(-1)!.nodes.find(n=>n.id==="beta")!;
  assert.equal(beta.version, 0);
  const gamma = result.checkpoints.at(-1)!.nodes.find(n=>n.id==="gamma")!;
  assert.equal(gamma.value, "B");
});
test("fork preserves exact prefix and isolates parent state", () => {
  const base = simulate(demo);
  const old = JSON.stringify(base);
  const step = 1;
  const branch = forkTimeline(base, step, {kind:"crash",node:"alpha"});
  const prefix = checkpointEventCount(base, step);
  assert.deepEqual(branch.events.slice(0,prefix), base.events.slice(0,prefix));
  assert.equal(branch.events[prefix]?.kind,"crash");
  assert.ok(branch.events.some(e=>e.kind==="rejected"));
  assert.equal(JSON.stringify(base), old);
  assert.notDeepEqual(branch.checkpoints.at(-1),base.checkpoints.at(-1));
});
test("causal chain includes the write, send and receipt in increasing order", () => {
  const result = simulate(demo);
  const applied = result.events.find(e=>e.kind==="apply")!;
  assert.deepEqual(causalChain(result,applied.id).map(e=>e.kind),["write","send","apply"]);
});
test("invalid scenarios and fork indices fail before running", () => {
  assert.throws(()=>simulate({...demo,nodes:["alpha","alpha"]}));
  assert.throws(()=>simulate({...demo,actions:[{kind:"write",at:NaN,value:"x"}]}));
  assert.throws(()=>simulate({...demo,actions:[{kind:"crash",at:1,node:"unknown"}]}));
  assert.throws(()=>forkTimeline(simulate(demo),-1,{kind:"crash",node:"alpha"}));
});
test("same-time faults execute first", () => {
  const t = simulate({...demo, actions:[{kind:"write",at:1,value:"X"},{kind:"crash",node:"alpha",at:1}]});
  assert.deepEqual(t.events.map(e=>e.kind),["crash","rejected"]);
});

test("named scenarios exercise distinct outcomes", async ()=>{
  const {scenarios}=await import("../src/scenarios.ts");
  const outage=simulate(scenarios.outage!.scenario);
  assert.ok(outage.events.some(e=>e.kind==="rejected"));
  assert.equal(summarize(outage.checkpoints.at(-1)!).converged,true);
  const divergence=simulate(scenarios.divergence!.scenario);
  assert.equal(summarize(divergence.checkpoints.at(-1)!).converged,false);
});
