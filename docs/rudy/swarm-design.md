# RUDY swarm design

## Team ownership

| Team | Lead responsibility |
|---|---|
| Command | The General prioritizes parent missions, owns quota overrides and final test, commit and release decisions. The Watch Officer dispatches, reconciles and reports blockers. |
| Swarm Lab | Cody.1 (CW5) owns the pilot, job contract, scheduling design and evidence gates. |
| Desktop App | The existing App Dev & UI and Company Branch squads own Tauri implementation and integration. |
| QA | Independent reviewer and deterministic acceptance checks. Reliability owns runtime regressions and may supply QA reviewers. |
| Docs/Playbooks | Owns runbooks, reproducible job recipes and documentation validation. |
| Release | Packages verified evidence and prepares the release checklist for Command. |
| Existing specialist teams | Intelligence, TikTok Intel, Scouts, Pathfinders and Recruiters supply research. Red Team and Blue Team supply scoped defensive review. Ops, School, Finance, Creative/3D Studio, Media & Org and Agent Ops keep their current remits. |

Keep the Army and Company Branch seat rotation. Seats are role assignments, and active worker concurrency is a runtime limit. New leads borrow available workers across teams through the same queue.

## Dispatch and shared state

The existing `store.py` provides SQLite missions and events, idempotent creation and owner leases. `runner.py` runs sequential steps within a mission, checkpoints progress, handles bounded retries and cancellation, and records verification. `playbooks.py` registers workflows. `playbooks_local.py` reads bounded inputs and writes checked artifacts. The external `watch.py` promotes backlog items and processes two local jobs serially per pass. It starts the organization in a separate process. The backlog is intake for work assignments. SQLite is the proposed swarm blackboard.

1. Command gives a team lead a parent objective, acceptance criteria, constraints and deadline. The lead creates small jobs with a stable ID, parent ID, team, owner role, dependency IDs, permitted reads and writes, input artifact revisions, output destination, acceptance check and budget. Reject unknown dependencies, cycles and overlapping writes when planning.
2. The Watch promotes only jobs whose prerequisites have current passing evidence. For the pilot it claims existing mission rows by stable parent/job idempotency key. Independent ready jobs can overlap file reads, CPU checks and artifact preparation. Keep at most two active local jobs and one Ollama call across both the local and org lanes. Defer when full. Any path outside pilot admission remains outside the concurrency guarantee.
3. Each worker gets the smallest applicable brief and a mission-specific artifact directory. It writes an attempt-specific artifact and posts a reference, revision or digest, summary, check evidence and open issues. Record lifecycle through existing mission statuses and events, with parent/job references in mission input. Queue files can be reconciled from actual mission status. Lease expiry permits safe resumption. Ambiguous side effects need explicit reconciliation before replay. A cancelled or stale worker cannot publish an accepted result.
4. QA checks each artifact against its brief with an allowlisted deterministic check or structured source-evidence check. Record verifier identity, recipe, exact artifact digest and pass/fail evidence. Require an independent reviewer for semantic judgments. A repair attempt receives bounded failure evidence and invalidates stale passes. Missing checks, reviewer availability or quota yield pending or blocked status. One bounded repair may run within the same budget.
5. The lead aggregates verified results and records blocked dependencies separately. The General receives an acceptance summary, artifact links, check results and unresolved blockers. A parent is ready only when required artifacts pass against their current versions. The General runs final repo tests and decides whether to commit or release.

Example pilot mission: document the desktop report interface. Desktop App inspects route and response definitions while Docs/Playbooks inventories existing operator instructions. QA reconciles both outputs with the source once both prerequisites pass. The lead hands Command the verified interface note and remaining gaps.

## Admission and rollout

Keep installed models only. Start with one GPU permit because model and context residency vary within 16 GB. Use a common, process-safe gate for the local and organization callers, with bounded waiting, crash recovery and release on timeout or cancellation. Alternate eligible lanes when both are waiting. Keep the existing per-mission token accounting and cap response size and wall time. Defer an expired job or exhausted retry budget to Command. Claude and Codex are reserved for code work or review requiring escalation, subject to existing usage limits. Track queue age, GPU wait, completion, failed checks and premium usage before increasing concurrency.

Pilot in dependency order: T060 job manifest and readiness, T061 artifact handoffs and review, T062 local admission, T063 artifact-only dispatch pilot, T064 lead SOP and roster mapping. Use one code writer until the General provisions isolated writable worktrees. The dispatch pilot consumes the prior slices. Leave the production schedule under General control.

> RULES: never touch src/openjarvis/engine/nim.py or tests/engine/test_nim.py; don't commit or push (the General runs the tests and commits); never hardcode phone numbers, emails or secrets (the fork is PUBLIC); never download models; no outbound messages, accounts or billing.

