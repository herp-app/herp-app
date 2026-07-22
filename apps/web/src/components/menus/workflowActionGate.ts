/**
 * Pure helpers of the workflow menu-action button — the entity-gate check
 * against the hid of the record in the button's data context.
 */

export interface IWorkflowTriggerGate {
    bundle?: string;
    entity?: string;
}

/** Bundle/entity names encoded in a content hid ("Content__<b>__<e>.<id>"). */
export function parseContentHid(contentId: string | undefined): { bundle: string; entity: string } | undefined {
    if (!contentId) return undefined;
    const parts = contentId.split(".")[0].split("__");
    if (parts.length !== 3 || parts[0] !== "Content") return undefined;
    return { bundle: parts[1], entity: parts[2] };
}

/**
 * Whether the button's context satisfies the trigger's gate: no gate passes
 * always (with or without a record); a gate requires a record of the
 * configured bundle/entity.
 */
export function gateSatisfied(gate: IWorkflowTriggerGate | undefined, contentId: string | undefined): boolean {
    const bundle = (gate?.bundle ?? "").trim();
    const entity = (gate?.entity ?? "").trim();
    if (!bundle && !entity) return true;
    const parsed = parseContentHid(contentId);
    if (!parsed) return false;
    if (bundle && parsed.bundle !== bundle) return false;
    if (entity && parsed.entity !== entity) return false;
    return true;
}

/** Human-readable gate description for the disabled-button tooltip. */
export function gateLabel(gate: IWorkflowTriggerGate | undefined): string {
    return `${gate?.bundle ?? "*"}/${gate?.entity ?? "*"}`;
}
