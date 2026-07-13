/**
 * Strict reading of a `conditions` config value (If/Switch cases, While,
 * scheduled-query trigger) — the shared herp-types implementation, re-exported
 * so engine code keeps one import site. Absent values yield `{}` (matches
 * everything, the behavior of an absent conditions config); UNREADABLE values
 * (broken JSON string, non-object) yield `undefined` — callers must fail
 * loudly instead of silently degrading to a match-all filter.
 */
export { parseWorkflowConditions as parseConditions } from "herp-types";
