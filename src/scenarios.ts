import { demo } from "./engine.ts";
import type { Scenario } from "./engine.ts";

export const scenarios: Record<string,{name:string;description:string;scenario:Scenario}> = {
  replication:{name:"Replication and partition",description:"Observe late packets, a severed link, and eventual convergence.",scenario:demo},
  outage:{name:"Primary outage",description:"Writes fail during an outage and resume after recovery.",scenario:{
    nodes:["alpha","beta","gamma"],primary:"alpha",seed:11,
    actions:[{kind:"write",at:1,value:"Before"},{kind:"crash",at:2,node:"alpha"},
      {kind:"write",at:3,value:"Rejected"},{kind:"recover",at:8,node:"alpha"},{kind:"write",at:9,value:"After"}],
  }},
  divergence:{name:"Persistent divergence",description:"An isolated replica remains stale without repair.",scenario:{
    nodes:["alpha","beta","gamma","delta"],primary:"alpha",seed:25,
    actions:[{kind:"write",at:1,value:"A"},{kind:"partition",at:5,from:"alpha",to:"delta"},
      {kind:"write",at:6,value:"B"},{kind:"write",at:9,value:"C"}],
  }},
};
