# Paradox

A time-travel playground for distributed systems. Run deterministic simulations, explore causal event histories, rewind, and inject faults to compare alternative timelines.

This project is under active development. The goal is a reproducible, interactive v1.0 simulator by January 24, 2027. No real systems or networks are targeted; every node, packet and failure is simulated locally.

## Engine

The first milestone models asynchronous primary/replica replication, simulated node crashes and recovery, network partitions, delayed deliveries, stale-version rejection, and deterministic checkpoint branching. Each scheduler step is atomic; the write's send events belong to the same checkpoint. This is a teaching model, not a consensus implementation.

```sh
npm ci
npm test
npm run build
npm run dev
```

Open the local address printed by Vite. Play the original timeline, select a checkpoint, and use the fault laboratory to create an alternative timeline. The original is preserved; the compare panel shows convergence at the end of each branch. The graph is a simulated network, not a connection to external hosts.

### Save and share experiments

Choose a built-in scenario for replication/partition, primary outage or persistent replica divergence. **Save locally** stores the current scenario, branch and checkpoint in browser local storage; **Restore local** recreates them after reload. **Export JSON** saves a portable replay document. **Import JSON** validates the version, bounded scenario and branch cursor before replacing current state. The timeline is recomputed from input rather than trusting imported computed events. Files are capped at 256 KiB. No session data is transmitted to a backend.

Browser regression tests (after building):

```sh
npx playwright install chromium
npm run test:e2e
```

Requires Node 24+. See [ROADMAP.md](ROADMAP.md) for release criteria.
