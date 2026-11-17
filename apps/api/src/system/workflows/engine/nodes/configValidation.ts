import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import BundleService from "../../../bundles/BundleService.js";
import EntityService from "../../../entities/EntityService.js";
import { parseConditions } from "./conditions.js";

/**
 * @file Save-time validation helpers shared by node types' `validateConfig`: checkable names,
 * conditions, and the keyed-trigger rule (unique keys per trigger type, at most one keyless
 * trigger) used by manual, menu, mobile and scan triggers.
 */

/**
 * Shared save-time validation helpers for `WorkflowNodeType.validateConfig`
 * implementations. All checks reject BEFORE persisting so a typo surfaces at
 * save time instead of as a runtime node failure; the runtime keeps enforcing
 * its own guards regardless.
 */

/** Only non-empty plain strings WITHOUT an expression are checkable at
 *  design time — `{{…}}` values resolve at runtime and are skipped. */
export function checkableName(value: unknown): value is string {
    return typeof value === "string" && value.length > 0 && !value.includes("{{");
}

/** Reject an unreadable conditions value (see parseConditions: broken JSON /
 *  non-object yields undefined). At runtime unreadable conditions fail the
 *  node or fire nothing — this gives the author save-time feedback instead. */
export function rejectInvalidConditions(workflow: Workflow, node: IWorkflowNode, value: unknown, what: string = "conditions"): void {
    if (parseConditions(value) !== undefined) { return; }
    throw new Error(`Workflow "${workflow.name}": node "${node.id}" has invalid ${what} — `
        + "expected a Mongo-style filter object (or a JSON string of one)");
}

/** Bundle/entity NAME binding gate: statically bound names must point at
 *  bundles/entities that exist. An entity may be checked without a bundle
 *  (e.g. the content-event trigger listens bundle-agnostically) — it still
 *  has to exist somewhere. Empty/missing values are allowed (other gates own
 *  those); expression values are skipped. */
export function validateEntityBinding(workflow: Workflow, node: IWorkflowNode): void {
    const config = (node.config ?? {}) as { bundle?: unknown; entity?: unknown };
    const bundle = checkableName(config.bundle) ? config.bundle : undefined;
    const entity = checkableName(config.entity) ? config.entity : undefined;

    if (bundle !== undefined && !BundleService.getInstance().getBundleByName(bundle)) {
        throw new Error(`Workflow "${workflow.name}": node "${node.id}" references the unknown bundle "${bundle}"`);
    }
    if (entity === undefined) { return; }
    if (bundle !== undefined) {
        if (!EntityService.getInstance().getEntityByName(bundle, entity)) {
            throw new Error(`Workflow "${workflow.name}": node "${node.id}" references the unknown entity `
                + `"${entity}" in bundle "${bundle}"`);
        }
    } else if (!EntityService.getInstance().getEntities().data.some(e => e.name === entity)) {
        throw new Error(`Workflow "${workflow.name}": node "${node.id}" references the unknown entity "${entity}"`);
    }
}

/**
 * Keyed-trigger gate (manual, menu, mobile, scan): several triggers of one type are only
 * addressable via distinct `config.key` values (REST passes the key as
 * `trigger`, menu actions store it on the action). Rejects duplicate
 * non-empty keys (reported at the later node of a pair) and any keyless
 * trigger as soon as more than one of its type exists — otherwise the
 * selection could never be deterministic.
 */
export function validateKeyedTrigger(workflow: Workflow, node: IWorkflowNode, label: string): void {
    const keyOf = (candidate: IWorkflowNode): string => {
        const raw = ((candidate.config ?? {}) as { key?: unknown }).key;
        return typeof raw === "string" ? raw.trim() : "";
    };
    const sameType = workflow.nodes.filter(n => n.nodeType === node.nodeType);
    const key = keyOf(node);
    if (key.length === 0) {
        if (sameType.length > 1) {
            const keyless = sameType.filter(n => keyOf(n).length === 0).map(n => n.id);
            throw new Error(`Workflow "${workflow.name}": several ${label}s require distinct keys — `
                + `node(s) ${keyless.map(id => `"${id}"`).join(", ")} have none`);
        }
        return;
    }
    for (const other of sameType) {
        if (other.id === node.id) { break; } // a duplicate pair reports at its LATER node
        if (keyOf(other) === key) {
            throw new Error(`Workflow "${workflow.name}": ${label} nodes "${other.id}" and "${node.id}" `
                + `share the key "${key}" — keys must be distinct`);
        }
    }
}
