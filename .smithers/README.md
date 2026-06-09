# brooks-lint × Smithers

This directory hosts the optional [Smithers](https://smithers.sh) workflow that
wraps `brooks-sweep` as a durable, resumable pipeline. It's a thin orchestrator
over the existing skill — no source under `skills/` or `commands/` is touched.

## What's here

- `workflows/brooks-sweep.tsx` — four sequential agent nodes (Review → Test →
  Debt → Audit), a `HumanTask` approval gate before any auto-fix mutation, and
  a final aggregation node that emits the existing Full Sweep Report shape.

## Why wrap the skill at all?

The `brooks-sweep` skill is already correct: it runs the four-dimension scan,
classifies findings, applies Safe + Extended-Safe fixes, and reports residuals.
What it can't do by itself:

1. **Resume mid-sweep.** A 10-minute audit pass that crashes on the last file
   has to start over. Smithers checkpoints each node, so a re-run picks up at
   the failed node with the prior dimensions cached.
2. **Pause for explicit consent before mutating the tree.** The skill asks once
   on stdin at Step 0. That works for an interactive shell; it doesn't work in
   CI, in a chat client, or when the operator stepped away. The workflow's
   `HumanTask` gate is durable — the run sits in `waiting-approval` until a
   human acks via CLI, GUI, or webhook.
3. **Honor the 3-retry retire policy per node.** `retires` on each `<Task>`
   maps directly to the skill's "retire after 3 failed attempts" rule, so a
   stuck dimension can't burn the whole budget.

The workflow defers to the skill for the actual prompts and fix logic — the
agent nodes invoke `brooks-lint:brooks-{review,test,debt,audit}` and the
aggregation node resumes `brooks-lint:brooks-sweep` at Step 2d. Skills remain
the single source of truth for what a finding *means* and how to fix it.

## Running it

```bash
# from the project you want swept
smithers up brooks-sweep --scope .
```

Smithers prints a run id; pause/resume/approve via:

```bash
smithers ps                  # see active runs
smithers why <runId>         # what's it waiting on
smithers approve <runId>     # ack the HumanTask gate
```

If you don't use Smithers, ignore this directory — the plugin works exactly as
documented in the top-level `README.md`.
