/** @file Iteration limits of the workflow loop containers (ForEach, While). */

export const DEFAULT_MAX_ITERATIONS = 100;
export const HARD_MAX_ITERATIONS = 1000;

/** The effective iteration limit of a loop container: the configured
 *  `maxIterations` (default 100), hard-capped at 1000. The cap bounds the
 *  CONFIGURABLE limit — exceeding the effective limit at runtime is always a
 *  loud failure, never a silent truncation. */
export function effectiveMaxIterations(config: Record<string, unknown>): number {
    const configured = typeof config.maxIterations === "number" && Number.isFinite(config.maxIterations)
        ? Math.floor(config.maxIterations)
        : DEFAULT_MAX_ITERATIONS;
    return Math.min(Math.max(1, configured), HARD_MAX_ITERATIONS);
}
