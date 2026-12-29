import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { causalChain, checkpointEventCount, demo, forkTimeline, simulate, summarize } from "./engine.ts";
import type { Event, Fault, Snapshot, Timeline } from "./engine.ts";
import { encodeSession, restoreSession, MAX_SESSION_BYTES, SESSION_KEY } from "./session.ts";
import type { SessionDocument } from "./session.ts";
import { scenarios } from "./scenarios.ts";
import "./styles.css";

const initialTimeline = simulate(demo);
const eventColor = (kind: Event["kind"]) => ["drop","crash","partition","rejected"].includes(kind) ? "danger" :
  ["apply","recover","heal","write"].includes(kind) ? "good" : "neutral";

function Graph({snapshot, timeline, event}: {snapshot:Snapshot;timeline:Timeline;event?:Event}) {
  const n = snapshot.nodes.length;
  const positions = snapshot.nodes.map((node,i)=>({node,
    x:n>4?16.7+(i%3)*33.3:50+31*Math.cos(-Math.PI/2+i*2*Math.PI/n),
    y:n>4?17+Math.floor(i/3)*33:50+31*Math.sin(-Math.PI/2+i*2*Math.PI/n)}));
  const links = positions.flatMap((a,i)=>positions.slice(i+1).map(b=>({a,b,blocked:snapshot.blocked.includes([a.node.id,b.node.id].sort().join("|"))})));
  return <div className={`graph ${n>4?"many-nodes":""}`} aria-label="Network topology">
    <svg className="wires" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {links.map(({a,b,blocked})=><line key={a.node.id+b.node.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={blocked?"wire blocked":event?.peer&&[event.node,event.peer].includes(a.node.id)&&[event.node,event.peer].includes(b.node.id)?"wire active":"wire"}/>)}
    </svg>
    {positions.map(({node,x,y}) => <div key={node.id} className={`node ${node.online?"online":"offline"} ${event?.node===node.id?"focused":""}`} style={{left:x+"%",top:y+"%"}}>
      <div className="node-head"><span className="dot" /><span className="node-name" title={node.id}>{node.id.toUpperCase()}</span><span className="node-role">{node.id===timeline.scenario.primary?"PRI":"REP"}</span></div>
      <div className="node-data"><strong title={node.value}>{node.value}</strong><span>v{node.version}</span></div>
      <small>{node.online?"Online":"Offline"}</small>
    </div>)}
    <div className="graph-key"><span><i className="key-line" />Connected</span><span><i className="key-line broken" />Partitioned</span></div>
  </div>;
}

function Metric({name,value,kind=""}:{name:string;value:string|number;kind?:string}) {
  return <div className="metric"><span>{name}</span><strong className={kind}>{value}</strong></div>;
}

function App() {
  const [original,setOriginal] = useState(initialTimeline);
  const [preset,setPreset] = useState("replication");
  const [branch,setBranch] = useState<{timeline:Timeline;step:number;fault:Fault}|null>(null);
  const [view,setView] = useState<"original"|"branch">("original");
  const [step,setStep] = useState(0);
  const [playing,setPlaying] = useState(false);
  const [faultType,setFaultType] = useState<Fault["kind"]>("crash");
  const [target,setTarget] = useState("beta");
  const [peer,setPeer] = useState("alpha");
  const [selected,setSelected] = useState<number|null>(null);
  const [error,setError] = useState("");
  const [sessionMessage,setSessionMessage] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const timeline = view==="branch"&&branch?branch.timeline:original;
  const currentStep = Math.min(step,timeline.checkpoints.length-1);
  const snapshot = timeline.checkpoints[currentStep]!;
  const count = checkpointEventCount(timeline,currentStep);
  const events = timeline.events.slice(0,count);
  const event = selected===null?events.at(-1):events.find(e=>e.id===selected)??events.at(-1);
  const stats = summarize(snapshot);
  const chain = useMemo(()=>event?causalChain(timeline,event.id):[],[timeline,event]);
  const maxStep = timeline.checkpoints.length-1;
  const eventList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (eventList.current) eventList.current.scrollTop = eventList.current.scrollHeight;
  }, [count, view]);

  useEffect(()=>{
    if (!playing) return;
    if (currentStep>=maxStep) {setPlaying(false);return;}
    const timer = window.setTimeout(()=>{setStep(s=>Math.min(maxStep,s+1));setSelected(null);},650);
    return ()=>window.clearTimeout(timer);
  },[playing,currentStep,maxStep]);

  function seek(next:number){setPlaying(false);setSelected(null);setStep(Math.max(0,Math.min(maxStep,next)));}
  function changeView(next:"original"|"branch"){setView(next);setPlaying(false);setSelected(null);setStep(0);setError("");}
  function inject() {
    if (view!=="original") {setError("Return to the original timeline to create a replacement branch.");return;}
    try {
      const fault:Fault = faultType==="partition"||faultType==="heal"?{kind:faultType,from:target,to:peer}:{kind:faultType,node:target};
      const next = forkTimeline(original,currentStep,fault);
      setBranch({timeline:next,step:currentStep,fault});
      setView("branch");setStep(currentStep+1);setPlaying(false);setSelected(null);setError("");
    } catch(e) {setError(e instanceof Error?e.message:"Could not create branch");}
  }
  const originalEnd = summarize(original.checkpoints.at(-1)!);
  const branchEnd = branch?summarize(branch.timeline.checkpoints.at(-1)!):null;

  function loadPreset(key:string) {
    const selected=scenarios[key];
    if(!selected)return;
    const next=simulate(selected.scenario);
    setPreset(key);setOriginal(next);setBranch(null);setTarget(next.scenario.nodes[1]!);
    setPeer(next.scenario.nodes[0]!);changeView("original");setSessionMessage("");
  }
  function currentSession(): SessionDocument {
    return {schema:1,scenario:original.scenario,branch:branch?{step:branch.step,fault:branch.fault}:null,view,step:currentStep};
  }
  function applySession(text:string) {
    const restored = restoreSession(text);
    setOriginal(restored.original);setPreset("custom");
    setBranch(restored.document.branch&&restored.alternative?{...restored.document.branch,timeline:restored.alternative}:null);
    setView(restored.document.view);setStep(restored.document.step);setSelected(null);setPlaying(false);
    setTarget(restored.original.scenario.nodes[1]!);setPeer(restored.original.scenario.nodes[0]!);
    setError("");setSessionMessage("Session restored.");
  }
  function sessionAction(action: "save"|"restore"|"export") {
    try {
      if(action==="save"){
        localStorage.setItem(SESSION_KEY,encodeSession(currentSession()));
        setSessionMessage("Session saved in this browser.");
      } else if(action==="restore"){
        const saved=localStorage.getItem(SESSION_KEY);
        if(!saved)throw new Error("No local session saved.");
        applySession(saved);
      } else {
        const url=URL.createObjectURL(new Blob([encodeSession(currentSession())],{type:"application/json"}));
        const a=document.createElement("a");a.href=url;a.download="paradox-session.json";a.click();
        window.setTimeout(()=>URL.revokeObjectURL(url),1000);
        setSessionMessage("Session exported.");
      }
    } catch(e){setSessionMessage(e instanceof Error?e.message:"Session operation failed");}
  }


  return <div className="shell">
    <header className="topbar"><div className="brand"><div className="brandmark" aria-hidden="true">⟲</div><div><h1>PARADOX</h1><p>Distributed systems time machine</p></div></div><div className="top-status"><span className="status-badge"><i/>LOCAL SIMULATION</span><span className="version">v0.1 · SEED {original.scenario.seed}</span></div></header>
    <main>
      <div className="intro"><div><h2>Rewrite the outcome.</h2><p>Explore asynchronous replication, rewind to a checkpoint, and inject a fault to create a counterfactual timeline.</p></div><button className="secondary" onClick={()=>{loadPreset("replication");}}>Reset experiment</button></div>
      <div className="session-toolbar" aria-label="Session controls">
        <label htmlFor="preset">Scenario</label><select id="preset" value={preset} onChange={e=>loadPreset(e.target.value)}>
          {Object.entries(scenarios).map(([key,value])=><option key={key} value={key}>{value.name}</option>)}
          {preset==="custom"&&<option value="custom">Imported session</option>}
        </select>
        <button className="secondary" onClick={()=>sessionAction("save")}>Save locally</button>
        <button className="secondary" onClick={()=>sessionAction("restore")}>Restore local</button>
        <button className="secondary" onClick={()=>sessionAction("export")}>Export JSON</button>
        <button className="secondary" onClick={()=>fileInput.current?.click()}>Import JSON</button>
        <input ref={fileInput} aria-label="Import session file" type="file" accept="application/json,.json" hidden onChange={async e=>{
          const file=e.target.files?.[0];e.target.value="";if(!file)return;
          try{if(file.size>MAX_SESSION_BYTES)throw new Error("Session exceeds 256 KiB");applySession(await file.text());}
          catch(error){setSessionMessage(error instanceof Error?error.message:"Import failed");}
        }}/>
        <span role="status">{sessionMessage}</span>
      </div>
      <section className="metrics" aria-label="Current simulation metrics">
        <Metric name="Simulation time" value={`${snapshot.now} ticks`}/>
        <Metric name="Nodes online" value={`${stats.online} / ${snapshot.nodes.length}`} kind={stats.online===snapshot.nodes.length?"positive":"warning"}/>
        <Metric name="Pending operations" value={stats.pending}/>
        <Metric name="State" value={stats.converged?"Converged":`${stats.stale} stale`} kind={stats.converged?"positive":"warning"}/>
      </section>
      <div className="workspace">
        <section className="panel network"><div className="panel-header"><div><h3>Network state</h3><p>Primary / asynchronous replicas</p></div><span className={`timeline-tag ${view}`}>{view==="original"?"ORIGINAL":"COUNTERFACTUAL"}</span></div>
          <Graph snapshot={snapshot} timeline={timeline} event={event}/>
          <div className="transport"><div className="transport-row"><div className="buttons"><button onClick={()=>seek(currentStep-1)} disabled={currentStep===0} aria-label="Previous checkpoint">◀</button><button className="play" onClick={()=>{if(currentStep===maxStep)setStep(0);setSelected(null);setPlaying(!playing)}} aria-label={playing?"Pause":"Play"}>{playing?"Ⅱ":"▶"}</button><button onClick={()=>seek(currentStep+1)} disabled={currentStep===maxStep} aria-label="Next checkpoint">▶|</button></div><label htmlFor="scrubber">Checkpoint {currentStep} / {maxStep}</label></div><input aria-label="Replay checkpoint" id="scrubber" type="range" min="0" max={maxStep} value={currentStep} onChange={e=>seek(Number(e.target.value))}/><div className="range-labels"><span>t=0</span><span>t={timeline.checkpoints.at(-1)!.now}</span></div></div>
        </section>
        <section className="panel injector"><div className="panel-header"><div><h3>Fault laboratory</h3><p>Fork at the selected checkpoint.</p></div></div><div className="form">
          <label htmlFor="fault">Intervention</label><select id="fault" value={faultType} onChange={e=>setFaultType(e.target.value as Fault["kind"])}><option value="crash">Crash node</option><option value="recover">Recover node</option><option value="partition">Partition link</option><option value="heal">Heal link</option></select>
          <label htmlFor="node">Target node</label><select id="node" value={target} onChange={e=>setTarget(e.target.value)}>{original.scenario.nodes.map(node=><option key={node}>{node}</option>)}</select>
          {(faultType==="partition"||faultType==="heal")&&<><label htmlFor="peer">Peer node</label><select id="peer" value={peer} onChange={e=>setPeer(e.target.value)}>{original.scenario.nodes.map(node=><option key={node}>{node}</option>)}</select></>}
          <button className="primary" disabled={view==="branch"} onClick={inject}>⟲ Create alternate timeline</button>
          {error&&<p role="alert" className="error">{error}</p>}
          <p className="subtle">{view==="branch"?"Switch to Original to fork again.":"The original timeline remains unchanged."}</p>
        </div><div className="compare"><h3>Compare final states</h3><div className="compare-row"><div><span className="branch-dot orig"/>Original</div><strong className={originalEnd.converged?"positive":"warning"}>{originalEnd.converged?"Converged":`${originalEnd.stale} stale`}</strong></div><div className="compare-row"><div><span className="branch-dot alt"/>Alternative</div><strong className={branchEnd?(branchEnd.converged?"positive":"warning"):"muted"}>{branchEnd?(branchEnd.converged?"Converged":`${branchEnd.stale} stale`):"Not created"}</strong></div></div></section>
      </div>
      <section className="panel history">
        <div className="panel-header"><div><h3>Event history</h3><p>Click an event to inspect its causal chain.</p></div><div className="tabs" aria-label="Timeline"><button className={view==="original"?"chosen":""} aria-pressed={view==="original"} onClick={()=>changeView("original")}>Original</button><button className={view==="branch"?"chosen":""} aria-pressed={view==="branch"} disabled={!branch} onClick={()=>changeView("branch")}>Alternative</button></div></div>
        <div className="history-grid"><div className="event-list" ref={eventList} aria-label="Event log">
          {events.length===0?<div className="empty">No events yet. Press play or move the checkpoint slider.</div>:events.map(e=><button key={e.id} className={`event-row ${event?.id===e.id?"selected":""}`} onClick={()=>setSelected(e.id)}><span className="event-time">t{String(e.at).padStart(2,"0")}</span><span className={`event-kind ${eventColor(e.kind)}`}>{e.kind}</span><span className="event-desc">{e.node}{e.peer?" ↔ "+e.peer:""} · {e.detail}</span><span className="event-id">#{e.id}</span></button>)}
        </div><aside className="causality"><h4>Causal chain</h4>{chain.length===0?<p className="muted">Select an event to see its ancestry.</p>:chain.map((e,i)=><div key={e.id} className="chain-item"><span className="chain-step">{i+1}</span><div><strong>{e.kind.toUpperCase()}</strong><p>{e.node} · t={e.at} · #{e.id}</p></div></div>)}</aside></div>
      </section>
      <footer>Deterministic, local simulation. Not a real consensus protocol or network fault-injection tool.</footer>
    </main>
  </div>;
}
createRoot(document.getElementById("root")!).render(<App/>);
