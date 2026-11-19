# Reusing Minions and Conductor in RUDY

The reusable seam is Conductor's plan parsing and dependency validation. Extract it before trying a two-step local drafting pilot. The current agent entry points bind planning, provider calls and tracing together. Preserving RUDY's execution and privacy behavior requires more than an under-one-hour flag change.

## What the hybrid agents do

- `MinionsAgent` uses the inherited `LocalCloudAgent.run()` entry point. `_run_paradigm()` constructs a local OpenAI-compatible client and a cloud supervisor, then delegates to the external `Minion` or `Minions` protocol. The former uses a single local worker. The latter can fan out work using the same configured local client. The supervisor asks for intermediate work and decides when to return an answer, within the configured round limit. This path applies process-wide SDK compatibility patches, can prefetch web context for question-shaped metadata, and records worker and supervisor messages. `_run_swe()` is a separate repository agent-loop path.
- `ConductorAgent` uses the same inherited entry point. `_run_paradigm()` asks a cloud planner for up to five steps in `model_id`, `subtasks`, and `access_list`. It retries a malformed plan once and then falls back to the last pool entry. Execution is serial in plan order, even for independent steps. Each worker sees the question and only the earlier results selected by its access list. The last worker's text is the ordinary final answer. The pool can include hosted models, and dispatch traces include prompts.

## How it maps to RUDY

| Hybrid role | RUDY equivalent | Integration boundary |
| --- | --- | --- |
| Supervisor or planner | General or an explicitly assigned Claude/Codex lead can supply a plan. | `org.due()` skips Claude/Codex seats. Passing a plan into a mission needs an explicit input or handoff. A seat ID by itself cannot invoke a lead. |
| Indexed worker | `llm.LADDER` tiers 1 and 2 represent the two local Ollama models. `company.Job.tier` maps `local1` to tier 1 and `local2` to tier 2. | Map plan indexes to an explicit, ordered tier list. `playbooks_local.WORKERS` supplies queue labels and `local.task` declares the first label while requesting tier 2. The labels do not select a model. |
| Worker identity | `org.seats()` expands roles into stable seat IDs with duties, charters and cadences. | Keep seat IDs for assignment and accounting. Many seats share a model, and script seats need no model. `company.work()` runs due seats serially under an org lock and budget, while `run_seat()` records their results and usage. |
| Execution and join | `local.task` reads bounded sources, drafts through `runner.run()` and `llm.chat()`, validates the draft, then writes it atomically inside the vault. | Keep the runner's lease, retry and checkpoint behavior, credential checks and destination validation. `company.Job.ask()` also wraps `llm.chat()` with a seat charter, bounded context and per-seat token accounting. |

## Function-level decision

| Function | Decision |
| --- | --- |
| `conductor._parse_plan(text, n_workers)` and `_validate_plan(plan, n_workers)` | Extract these pure helpers and have both Conductor and the RUDY pilot call them. They supply the new pilot's plan validation, which `local.task` currently has no need for. Preserve Conductor's JSON and literal compatibility. RUDY should additionally enforce a two-step ceiling, strict integer indexes, explicit predecessor lists, and a single allowed outcome for each step. Plan shape validation alone grants no permission to run tools or write files. |
| `conductor._build_step_prompt(question, subtask, prior_steps, access)` | Reuse the predecessor-selection logic if useful after extraction. Keep RUDY's source-as-data system message and explicit context bounds. The current helper always includes the question, interpolates prior outputs verbatim and applies no size cap, so it cannot replace `playbooks_local._prompt()` directly. |
| `conductor._default_pool()`, `_resolve_worker_pool()`, `_call_worker()` and `ConductorAgent._call_worker_secured()` | Keep `llm.LADDER`, `llm.chat()` and `company.Job.ask()`. The Conductor pool can probe endpoints and resolve hosted routes. Its local branch calls an OpenAI-compatible vLLM helper and returns a tuple. RUDY uses Ollama's native `/api/chat`, its own context and JSON controls, and a result dictionary with route, tier, timing and usage. |
| `ConductorAgent.run()`, `_run_paradigm()` and `MinionsAgent.run()`, `_run_paradigm()` | Keep `runner.run()` for missions and `company.run_seat()` for duties. Neither hybrid agent owns RUDY mission state, verified checkpoints, vault writes or seat accounting. Minions also binds an external protocol dependency, provider clients and conversation logging. A flag alone would leave those differences in place. |
| `minions._context_for()`, `_prefetch_context_secured()` and `_run_swe()` | Keep `playbooks_local._read()` and its credential screening. `_context_for()` packages benchmark metadata, prefetch can make outbound requests, and the SWE path serves a separate repository workflow. None implements bounded local file intake. |

Start with synthetic two-step drafting in `tests/rudy/` using fake chat calls. Keep the pilot disabled by default, run workers serially, and route all writes through the existing verified playbook path. Revisit Company integration only after the pilot shows that two steps improve output enough to justify the extra model call.
