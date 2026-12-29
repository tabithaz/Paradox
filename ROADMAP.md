# Paradox v1.0 release roadmap

Target: January 24, 2027.

## Acceptance criteria

- [x] Deterministic discrete-event simulation with bounded scenario inputs.
- [x] Model primary/replica asynchronous replication, node crashes/recovery, and link partitions/healing.
- [x] Stable causal event IDs, checkpoints, and counterfactual forks that preserve the completed prefix.
- [x] Interactive graph, scrubber, step/play, causal inspection, and side-by-side final-state branch comparison.
- [x] Named demos and validated import/export of scenarios and replay branches.
- [ ] Scenario editor for custom node layouts and scheduled faults.
- [ ] Additional network behavior (configurable delay, duplicated delivery, retry policy, and deterministic ordering).
- [ ] User-visible invariants and failure explanations with regression tests.
- [x] Local session persistence, versioned replay documents, and invalid-input checks.
- [ ] Automated tests, typechecking, production build, accessible interface, reproducible hosting and container.
- [ ] End-to-end browser tests, stress/capacity tests, demo walkthrough and tagged v1.0 release.

## Architecture

The first milestone uses a pure TypeScript engine and React frontend for a zero-backend, offline-friendly workflow. The event loop is deterministic and does not contact real infrastructure. A Rust core, server-side persistence, and WebSocket streaming are extensions if they measurably improve the project; the release criteria prioritize a complete working simulator.

## Non-goals

No real network scanning or fault injection, real consensus protocol, production distributed-system guarantees, or external infrastructure deployment. No personal information, secrets or paid services.
