# Smithers demo branch

This branch adds a `.smithers/` directory that wraps the existing
`brooks-sweep` mode as a durable [Smithers](https://smithers.sh) workflow.

## What changed

Two new files, zero modifications to `skills/`, `commands/`, `hooks/`,
`scripts/`, or any user-facing surface:

| File | Purpose |
|------|---------|
| `.smithers/workflows/brooks-sweep.tsx` | Four agent nodes (Review → Test → Debt → Audit) chained sequentially, a `HumanTask` approval gate before any mutation, and an aggregation node that emits the existing Full Sweep Report shape. |
| `.smithers/README.md` | Explains what the wrapper does and how to opt in. |
| `SMITHERS_DEMO.md`    | This file. |

## Why Smithers helps brooks-sweep specifically

`brooks-sweep` is already a four-stage pipeline (`review → test → debt → audit`)
with a documented 3-retry retire policy, an iteration cap, and a Step 0 consent
prompt. Wrapping it as a Smithers workflow turns those existing rules into
*durable* infrastructure instead of conventions enforced inside one process:

- **Checkpoint per dimension.** Today, a crash in the audit pass means rerunning
  review + test + debt. With Smithers, only the failed node re-runs — the prior
  three dimensions return cached outputs.
- **Per-node retry budgets.** `retires={3}` on each `<Task>` maps 1:1 to the
  skill's "retire after 3 failed attempts" rule, but enforced by the
  orchestrator rather than the prompt.
- **Durable consent.** The Step 0 stdin prompt becomes a `HumanTask` gate that
  pauses the run indefinitely until an operator approves via CLI, GUI, or
  webhook. This is what makes the sweep usable in CI and in chat clients where
  there is no live stdin.
- **Same report.** The aggregation node returns the existing Full Sweep Report
  schema, so any downstream dashboard or CI summary keeps working unchanged.

## What did NOT change

- No file under `skills/`, `commands/`, `hooks/`, `scripts/`, `evals/`, or
  `docs/` is modified. The skill prompts remain the single source of truth.
- `package.json`, manifests, and the eval suite are untouched — `npm run
  validate` and `npm run evals` pass identically before and after.
- Smithers is an *optional* opt-in: users who don't have it installed are
  unaffected and the plugin works exactly as documented in `README.md`.
