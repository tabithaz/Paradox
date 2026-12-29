import { simulate, forkTimeline, validateScenario } from "./engine.ts";
import type { Action, Fault, Scenario, Timeline } from "./engine.ts";

export const SESSION_KEY = "paradox.session.v1";
export const MAX_SESSION_BYTES = 256 * 1024;
export type SessionDocument = {
  schema: 1;
  scenario: Scenario;
  branch: {step:number;fault:Fault}|null;
  view: "original"|"branch";
  step: number;
};
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a JSON object");
  return value as Record<string, unknown>;
}
function cleanFault(value: unknown): Fault {
  const fault = record(value);
  if (fault.kind === "crash" || fault.kind === "recover") {
    if (typeof fault.node!=="string") throw new Error("Invalid fault target");
    return {kind:fault.kind,node:fault.node};
  }
  if (fault.kind === "partition" || fault.kind === "heal") {
    if (typeof fault.from!=="string"||typeof fault.to!=="string") throw new Error("Invalid fault link");
    return {kind:fault.kind,from:fault.from,to:fault.to};
  }
  throw new Error("Unknown fault type");
}
function cleanScenario(value: unknown): Scenario {
  const raw = record(value);
  if (!Array.isArray(raw.nodes) || typeof raw.primary !== "string" || typeof raw.seed !== "number" ||
      !Array.isArray(raw.actions) || raw.actions.length > 250 || raw.nodes.length > 8)
    throw new Error("Invalid scenario structure");
  const nodes = raw.nodes.map(node=>{if(typeof node!=="string")throw new Error("Invalid node");return node});
  const actions: Action[] = raw.actions.map(value=>{
    const action = record(value);
    if (typeof action.at !== "number") throw new Error("Invalid action time");
    if(action.kind==="write") {
      if(typeof action.value!=="string")throw new Error("Invalid value");
      return {kind:"write",value:action.value,at:action.at};
    }
    return {...cleanFault(action),at:action.at};
  });
  const scenario = {nodes,primary:raw.primary,seed:raw.seed,actions};
  validateScenario(scenario);
  return scenario;
}

export function restoreSession(text: string): {document:SessionDocument;original:Timeline;alternative:Timeline|null} {
  if (typeof text !== "string" || text.length > MAX_SESSION_BYTES || new TextEncoder().encode(text).length > MAX_SESSION_BYTES)
    throw new Error("Session exceeds 256 KiB");
  const root = record(JSON.parse(text));
  if (root.schema !== 1) throw new Error("Unsupported session version");
  const scenario = cleanScenario(root.scenario);
  const original = simulate(scenario);
  let alternative: Timeline|null = null;
  let branch: SessionDocument["branch"] = null;
  if(root.branch !== null) {
    const raw = record(root.branch);
    if(typeof raw.step!=="number"||!Number.isSafeInteger(raw.step))throw new Error("Invalid branch checkpoint");
    branch = {step:raw.step,fault:cleanFault(raw.fault)};
    alternative = forkTimeline(original,branch.step,branch.fault);
  }
  if(root.view !== "original" && root.view !== "branch")throw new Error("Invalid timeline view");
  if(root.view==="branch"&&!alternative)throw new Error("Session branch is missing");
  const timeline=root.view==="branch"?alternative!:original;
  if(typeof root.step!=="number"||!Number.isSafeInteger(root.step)||root.step<0||root.step>=timeline.checkpoints.length)
    throw new Error("Invalid replay cursor");
  return {document:{schema:1,scenario,branch,view:root.view,step:root.step},original,alternative};
}
export function encodeSession(document: SessionDocument): string {
  // Round-trip and emit only canonical scenario fields, never arbitrary state
  // or a client-supplied checkpoint. The timeline is recomputed on restore.
  return JSON.stringify(restoreSession(JSON.stringify(document)).document,null,2);
}
