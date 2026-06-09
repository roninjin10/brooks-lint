// smithers-display-name: Brooks Sweep
// smithers-source: Durable wrapper for the brooks-sweep skill — Review → Test → Debt → Audit
// with a HumanTask gate before any auto-fix mutation.
/** @jsxImportSource smithers-orchestrator */
import { createSmithers } from "smithers-orchestrator";
import { z } from "zod/v4";

// ── Schemas ──────────────────────────────────────────────────────────────────
// Mirror the Iron Law finding shape produced by the existing brooks-* skills.
const findingSchema = z.object({
  riskCode: z.string(), // e.g. R1–R6, T1–T6
  file: z.string(),
  lineRange: z.string().default(""),
  severity: z.enum(["critical", "warning", "suggestion"]).default("warning"),
  fixClass: z.enum(["safe", "extended-safe", "residual"]).default("residual"),
  symptom: z.string().default(""),
  source: z.string().default(""),
  consequence: z.string().default(""),
  remedy: z.string().default(""),
});
type Finding = z.infer<typeof findingSchema>;

const dimensionSchema = z.object({
  dimension: z.enum(["review", "test", "debt", "audit"]),
  scanned: z.number().int().default(0),
  findings: z.array(findingSchema).default([]),
  summary: z.string().default(""),
});
type Dimension = z.infer<typeof dimensionSchema>;

const approvalSchema = z.object({
  approved: z.boolean(),
  note: z.string().nullable().default(null),
});

const reportSchema = z.object({
  mode: z.literal("Full Sweep"),
  healthScore: z.number().int().min(0).max(100).default(100),
  applied: z.array(findingSchema).default([]),
  residual: z.array(findingSchema).default([]),
  unresolvable: z.array(findingSchema).default([]),
  summary: z.string().default(""),
});

const inputSchema = z.object({
  scope: z.string().default("."),
  // Mirrors sweep-guide.md Step 6c cap on non-critical rounds.
  maxIterations: z.number().int().min(1).max(10).default(3),
  // Mirrors sweep-guide.md Step 6d 3-retry retire policy, per-node.
  retiresAfter: z.number().int().min(1).max(5).default(3),
});

const { Workflow, Task, Sequence, Approval, smithers, outputs } = createSmithers({
  input: inputSchema,
  review: dimensionSchema,
  test: dimensionSchema,
  debt: dimensionSchema,
  audit: dimensionSchema,
  preMutationApproval: approvalSchema,
  report: reportSchema,
});

// ── Prompts ──────────────────────────────────────────────────────────────────
// We do NOT re-author the analysis prompts here — we delegate to the skill so
// the source of truth stays under `skills/brooks-*/`.
const dimensionPrompt = (dimension: Dimension["dimension"], scope: string) =>
  `Invoke the \`brooks-lint:brooks-${dimension}\` skill against scope \`${scope}\`.
Follow the skill's guide exactly through the SCAN + CLASSIFY phases only —
DO NOT apply fixes yet. Return findings as JSON conforming to dimensionSchema:
{ dimension: "${dimension}", scanned, findings: [...], summary }.`;

const mutationPrompt = (scope: string) =>
  `Invoke the \`brooks-lint:brooks-sweep\` skill against scope \`${scope}\`,
resuming from Step 2d (apply Safe + Extended-Safe fixes) using the queued
findings from this workflow's review/test/debt/audit outputs. Honor the
skill's 3-retry retire policy and the iteration cap from input.maxIterations.
Return a JSON object conforming to reportSchema.`;

// ── Workflow ─────────────────────────────────────────────────────────────────
export default smithers((ctx) => {
  const approval = ctx.outputs.preMutationApproval;
  const proceedWithFix = approval?.approved === true;

  return (
    <Workflow name="brooks-sweep">
      <Sequence id="scan">
        {/* 1 — Review (R1–R6 code decay) */}
        <Task
          id="review"
          output={outputs.review}
          retries={ctx.input.retiresAfter}
          heartbeatTimeoutMs={900_000}
        >
          {dimensionPrompt("review", ctx.input.scope)}
        </Task>

        {/* 2 — Test (T1–T6 test decay) */}
        <Task
          id="test"
          output={outputs.test}
          retries={ctx.input.retiresAfter}
          heartbeatTimeoutMs={900_000}
        >
          {dimensionPrompt("test", ctx.input.scope)}
        </Task>

        {/* 3 — Debt (Pain × Spread accumulation lens over R-findings) */}
        <Task
          id="debt"
          output={outputs.debt}
          retries={ctx.input.retiresAfter}
          heartbeatTimeoutMs={900_000}
        >
          {dimensionPrompt("debt", ctx.input.scope)}
        </Task>

        {/* 4 — Audit (architecture integrity, mostly residual by design) */}
        <Task
          id="audit"
          output={outputs.audit}
          retries={ctx.input.retiresAfter}
          heartbeatTimeoutMs={900_000}
        >
          {dimensionPrompt("audit", ctx.input.scope)}
        </Task>
      </Sequence>

      {/* 5 — Pre-mutation HumanTask. Replaces the Step 0 pre-flight CLI prompt
            in the underlying skill so consent is durable across resumes. The
            sweep skill's hands-free guarantee (no further questions until
            Step 8) is preserved — this is the one and only interaction. */}
      {ctx.outputs.review && ctx.outputs.test && ctx.outputs.debt && ctx.outputs.audit && !approval ? (
        <Approval
          id="approve-mutations"
          output={outputs.preMutationApproval}
          request={{
            title: "Apply brooks-sweep auto-fixes to the working tree?",
            summary: summarizeForApproval(
              ctx.outputs.review,
              ctx.outputs.test,
              ctx.outputs.debt,
              ctx.outputs.audit,
            ),
            metadata: {
              scope: ctx.input.scope,
              maxIterations: ctx.input.maxIterations,
            },
          }}
        />
      ) : null}

      {/* 6 — Apply fixes + aggregate. Only runs after explicit approval; emits
            the existing Full Sweep Report shape so downstream tooling (CI
            summaries, dashboards) is unchanged. */}
      {proceedWithFix ? (
        <Task
          id="aggregate"
          output={outputs.report}
          retries={ctx.input.retiresAfter}
          heartbeatTimeoutMs={1_800_000}
        >
          {mutationPrompt(ctx.input.scope)}
        </Task>
      ) : null}
    </Workflow>
  );
});

// ── Helpers ──────────────────────────────────────────────────────────────────
function summarizeForApproval(review: Dimension, test: Dimension, debt: Dimension, audit: Dimension): string {
  const dims: Dimension[] = [review, test, debt, audit];
  const total = dims.reduce((n, d) => n + d.findings.length, 0);
  const critical = dims.reduce((n, d) => n + d.findings.filter((f) => f.severity === "critical").length, 0);
  const safe = dims.reduce(
    (n, d) => n + d.findings.filter((f) => f.fixClass === "safe" || f.fixClass === "extended-safe").length,
    0,
  );
  const residual = total - safe;
  return [
    `${total} findings across 4 dimensions (${critical} critical).`,
    `${safe} are Safe / Extended-Safe and will be auto-applied per the skill's fix-class rules.`,
    `${residual} are Residual and will be reported, not modified.`,
    `Approving this gate runs Step 2d–8 of skills/brooks-sweep/sweep-guide.md against ${dims[0] ? "the scope" : ""}.`,
  ].join(" ");
}
