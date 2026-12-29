/**
 * Deterministic discrete-event simulation of asynchronous primary/replica
 * replication. Not a consensus protocol and never sends real network traffic.
 */
export type NodeId = string;
export type NodeState = { id: NodeId; online: boolean; value: string; version: number };
export type Fault =
  | { kind: "crash" | "recover"; node: NodeId }
  | { kind: "partition" | "heal"; from: NodeId; to: NodeId };
export type Action = ({ kind: "write"; value: string } | Fault) & { at: number };
type Delivery = { kind: "deliver"; at: number; from: NodeId; to: NodeId; version: number; value: string; parent: number };
type Pending = (Action | Delivery) & { order: number };
export type Scenario = { nodes: NodeId[]; primary: NodeId; seed: number; actions: Action[] };
export type EventKind = "write" | "rejected" | "send" | "apply" | "stale" | "drop" | Fault["kind"];
export type Event = { id: number; at: number; kind: EventKind; node: NodeId; peer?: NodeId; parent?: number; version?: number; detail: string };
export type Snapshot = { now: number; nodes: NodeState[]; blocked: string[]; pending: Pending[]; nextOrder: number; nextVersion: number };
export type Timeline = { scenario: Scenario; events: Event[]; checkpoints: Snapshot[] };
const MAX_ACTIONS = 250;
const MAX_EVENTS = 5000;
const MAX_TIME = 100_000;
const MAX_NODES = 8;
const clone = <T>(value: T): T => structuredClone(value);
const link = (a: string, b: string) => [a, b].sort().join("|");
const faultKinds = new Set(["crash", "recover", "partition", "heal"]);

export function validateScenario(scenario: Scenario): void {
  if (!scenario || !Array.isArray(scenario.nodes) || scenario.nodes.length < 2 || scenario.nodes.length > MAX_NODES)
    throw new Error("A scenario must contain 2–8 nodes");
  if (scenario.nodes.some(n => typeof n !== "string" || !/^[A-Za-z0-9_-]{1,24}$/.test(n)) ||
      new Set(scenario.nodes).size !== scenario.nodes.length || !scenario.nodes.includes(scenario.primary))
    throw new Error("Node IDs must be unique and primary must exist");
  if (!Number.isSafeInteger(scenario.seed) || scenario.seed < 0 || scenario.seed > 0xffffffff)
    throw new Error("Seed must be a uint32");
  if (!Array.isArray(scenario.actions) || scenario.actions.length > MAX_ACTIONS) throw new Error("Invalid action count");
  for (const action of scenario.actions) {
    if (!action || !Number.isSafeInteger(action.at) || action.at < 0 || action.at > MAX_TIME) throw new Error("Invalid action time");
    if (action.kind === "write") {
      if (typeof action.value !== "string" || !action.value.trim() || action.value.length > 128)
        throw new Error("Write values must contain 1–128 characters");
    } else {
      validateFault(action, scenario.nodes);
    }
  }
}

function validateFault(fault: Fault, nodes: NodeId[]): void {
  if (!fault || !faultKinds.has(fault.kind)) throw new Error("Unsupported fault");
  if (fault.kind === "crash" || fault.kind === "recover") {
    if (!nodes.includes(fault.node)) throw new Error("Fault references an unknown node");
  } else if (fault.kind === "partition" || fault.kind === "heal") {
    if (!nodes.includes(fault.from) || !nodes.includes(fault.to) || fault.from === fault.to)
      throw new Error("Link must connect two distinct known nodes");
  }
}

function latency(seed: number, order: number, replica: NodeId): number {
  // Stable integer hash; no wall-clock, global random state or environment dependency.
  let n = (seed ^ Math.imul(order + 1, 0x9e3779b1)) >>> 0;
  for (const ch of replica) n = Math.imul(n ^ ch.charCodeAt(0), 16777619) >>> 0;
  return 1 + n % 5;
}
function initial(scenario: Scenario): Snapshot {
  return {
    now: 0, nodes: scenario.nodes.map(id => ({ id, online: true, value: "—", version: 0 })),
    blocked: [], pending: scenario.actions.map((action, order) => ({...action, order})),
    nextOrder: scenario.actions.length, nextVersion: 0,
  };
}

function priority(action: Pending): number {
  // Faults are evaluated before writes and deliveries at the same tick.
  return faultKinds.has(action.kind) ? 0 : action.kind === "write" ? 1 : 2;
}

function run(scenario: Scenario, state: Snapshot, events: Event[], checkpoints: Snapshot[]): Timeline {
  const getNode = (id: NodeId) => {
    const found = state.nodes.find(node => node.id === id);
    if (!found) throw new Error("Unknown node");
    return found;
  };
  const emit = (event: Omit<Event, "id" | "at">) => {
    if (events.length >= MAX_EVENTS) throw new Error("Timeline event budget exceeded");
    const item: Event = { id: events.length + 1, at: state.now, ...event };
    events.push(item);
    return item.id;
  };
  while (state.pending.length) {
    state.pending.sort((a, b) => a.at - b.at || priority(a) - priority(b) || a.order - b.order);
    const action = state.pending.shift()!;
    state.now = action.at;
    if (action.kind === "write") {
      const primary = getNode(scenario.primary);
      if (!primary.online) {
        emit({ kind: "rejected", node: primary.id, detail: "Primary offline; client write rejected" });
      } else {
        primary.version = ++state.nextVersion;
        primary.value = action.value;
        const parent = emit({ kind: "write", node: primary.id, version: primary.version, detail: `Committed "${action.value}" at primary` });
        for (const replica of state.nodes.filter(node => node.id !== primary.id)) {
          const order = state.nextOrder++;
          const ticks = latency(scenario.seed, order, replica.id);
          const send = emit({ kind: "send", node: primary.id, peer: replica.id, parent, version: primary.version, detail: `Queued replication · ${ticks} ticks` });
          state.pending.push({kind: "deliver", at: state.now + ticks, from: primary.id, to: replica.id, value: action.value, version: primary.version, order, parent: send});
        }
      }
    } else if (action.kind === "deliver") {
      const target = getNode(action.to);
      const sender = getNode(action.from);
      const base = { node: action.to, peer: action.from, parent: action.parent, version: action.version };
      if (!target.online || !sender.online || state.blocked.includes(link(action.from, action.to))) {
        emit({...base, kind: "drop", detail: !target.online || !sender.online ? "Node offline; packet lost" : "Network partition; packet lost"});
      } else if (target.version >= action.version) {
        emit({...base, kind: "stale", detail: "Late version ignored"});
      } else {
        target.version = action.version;
        target.value = action.value;
        emit({...base, kind: "apply", detail: `Applied "${action.value}"`});
      }
    } else if (action.kind === "crash" || action.kind === "recover") {
      getNode(action.node).online = action.kind === "recover";
      emit({kind: action.kind, node: action.node, detail: action.kind === "crash" ? "Node went offline" : "Node restarted; retained simulated state"});
    } else if (action.kind === "partition" || action.kind === "heal") {
      const key = link(action.from, action.to);
      if (action.kind === "partition" && !state.blocked.includes(key)) state.blocked.push(key);
      if (action.kind === "heal") state.blocked = state.blocked.filter(item => item !== key);
      emit({kind: action.kind, node: action.from, peer: action.to, detail: action.kind === "partition" ? "Bidirectional link cut" : "Bidirectional link restored"});
    }
    // Atomic scheduler step creates one checkpoint; write and its send events
    // are one transaction. A cursor may only fork at a completed step.
    checkpoints.push(clone(state));
  }
  return { scenario: clone(scenario), events, checkpoints };
}

export function simulate(scenario: Scenario): Timeline {
  validateScenario(scenario);
  const state = initial(clone(scenario));
  return run(scenario, state, [], [clone(state)]);
}

export function checkpointEventCount(timeline: Timeline, step: number): number {
  if (!Number.isInteger(step) || step < 0 || step >= timeline.checkpoints.length) throw new Error("Invalid checkpoint");
  // Each write produces one event and N-1 send events, each other action
  // produces exactly one. Replay from pending queue lengths/order to determine
  // the exact boundary by matching state nextOrder deltas.
  let events = 0;
  for (let i = 1; i <= step; i++) {
    const before = timeline.checkpoints[i - 1]!;
    const after = timeline.checkpoints[i]!;
    events += 1 + after.nextOrder - before.nextOrder;
  }
  return events;
}

export function forkTimeline(base: Timeline, step: number, fault: Fault): Timeline {
  validateFault(fault, base.scenario.nodes);
  const count = checkpointEventCount(base, step);
  const state = clone(base.checkpoints[step]!);
  // A branch happens immediately after this completed step. Give the new
  // fault an earlier order than any pending same-tick fault, without consuming
  // the deterministic order counter used to calculate replication delays.
  state.pending.push({...fault, at: state.now, order: -1});
  const prefix = clone(base.events.slice(0, count));
  return run(base.scenario, state, prefix, clone(base.checkpoints.slice(0, step + 1)));
}

export function causalChain(timeline: Timeline, id: number): Event[] {
  const chain: Event[] = [];
  const seen = new Set<number>();
  let current = timeline.events.find(e => e.id === id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.unshift(current);
    current = current.parent === undefined ? undefined : timeline.events.find(e => e.id === current!.parent);
  }
  return chain;
}

export function summarize(snapshot: Snapshot) {
  const version = Math.max(...snapshot.nodes.map(node => node.version));
  return {latestVersion: version, online: snapshot.nodes.filter(node => node.online).length,
    converged: snapshot.nodes.every(node => node.version === version), pending: snapshot.pending.length,
    stale: snapshot.nodes.filter(node => node.version !== version).length};
}

export const demo: Scenario = {
  nodes: ["alpha", "beta", "gamma"], primary: "alpha", seed: 42,
  actions: [
    {kind: "write", at: 1, value: "A"},
    {kind: "write", at: 5, value: "B"},
    {kind: "partition", at: 6, from: "alpha", to: "beta"},
    {kind: "write", at: 8, value: "C"},
    {kind: "heal", at: 12, from: "alpha", to: "beta"},
    {kind: "write", at: 15, value: "D"},
  ],
};
