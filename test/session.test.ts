import test from "node:test";
import assert from "node:assert/strict";
import { encodeSession, restoreSession, MAX_SESSION_BYTES } from "../src/session.ts";
import type { SessionDocument } from "../src/session.ts";
import { demo, forkTimeline, simulate } from "../src/engine.ts";

const document:SessionDocument={schema:1,scenario:demo,branch:{step:1,fault:{kind:"crash",node:"alpha"}},view:"branch",step:2};
test("session restores exact original and branch from scenario and fault",()=>{
  const text=encodeSession(document);
  const restored=restoreSession(text);
  assert.deepEqual(restored.document,document);
  assert.deepEqual(restored.original,simulate(demo));
  assert.deepEqual(restored.alternative,forkTimeline(simulate(demo),1,{kind:"crash",node:"alpha"}));
  assert.equal(text.includes("checkpoints"),false);
});
test("reject invalid versions, cursors, links, and oversized files",()=>{
  assert.throws(()=>restoreSession(JSON.stringify({...document,schema:2})));
  assert.throws(()=>restoreSession(JSON.stringify({...document,step:999})));
  assert.throws(()=>restoreSession(JSON.stringify({...document,branch:null})));
  assert.throws(()=>restoreSession(JSON.stringify({...document,branch:{step:1,fault:{kind:"partition",from:"alpha",to:"alpha"}}})));
  assert.throws(()=>restoreSession("x".repeat(MAX_SESSION_BYTES+1)));
});
test("unknown fields are not propagated into exported session",()=>{
  const restored=restoreSession(JSON.stringify({...document,private:"not session data",scenario:{...demo,extra:"discard"}}));
  assert.equal("private" in restored.document,false);
  assert.equal("extra" in restored.document.scenario,false);
});
