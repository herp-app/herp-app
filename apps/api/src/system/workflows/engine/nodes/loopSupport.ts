/**
 * @file Limits of loop containers: the per-container iteration limit (default 100, hard cap
 * 1000) and the per-job caps on loop body node executions and on loop iterations across all
 * nesting levels.
 */

export const DEFAULT_MAX_ITERATIONS = 100;
export const HARD_MAX_ITERATIONS = 1000;

/** Per-job cap on loop body node executions, all nesting levels and all
 *  containers of the job together (nested containers count themselves as a
 *  body execution of their parent). Per-level limits alone would allow
 *  1000³ executions in three levels; the cap also keeps the job trace (one
 *  run record per execution, one Mongo document) far below the 16 MB limit.
 *  Exceeding it fails the job loudly, never truncates silently. */
export const MAX_LOOP_BODY_EXECUTIONS_PER_JOB = 10_000;

/** Per-job cap on loop iterations (passes), all nesting levels and all
 *  containers of the job together. The execution cap alone does not bound
 *  passes whose body executes no node — an empty body, e.g. a forEach that
 *  only maps through `collect` — yet every pass still polls cancellation
 *  (one Mongo round trip) and resolves collect / While conditions: two
 *  nested 1000-item maps would run a million of them. Counted per claim
 *  (empty passes leave no trace record to seed from); a top-level container
 *  always runs within one claim, so every container's passes at all levels
 *  stay bounded. Exceeding it fails the job loudly, never truncates
 *  silently. */
export const MAX_LOOP_ITERATIONS_PER_JOB = 10_000;

/** The effective iteration limit of a loop container: the configured
 *  `maxIterations` (default 100), hard-capped at 1000. The cap bounds the
 *  CONFIGURABLE limit — exceeding the effective limit at runtime is always a
 *  loud failure, never a silent truncation (plan decision: hard limits). */
export function effectiveMaxIterations(config: Record<string, unknown>): number {
    const configured = typeof config.maxIterations === "number" && Number.isFinite(config.maxIterations)
        ? Math.floor(config.maxIterations)
        : DEFAULT_MAX_ITERATIONS;
    return Math.min(Math.max(1, configured), HARD_MAX_ITERATIONS);
}
