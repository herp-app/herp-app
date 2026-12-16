import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";
import type { IConfigKeyRule } from "../configTypes/keyRules.js";

/**
 * @file Workflow as a registered configuration type: the keys its `ensureWorkflow` writer persists,
 * its lifecycle slot and its owning service. Linkable, capture position and folder come from its
 * herp-types CONFIG_TYPES row: linkable true — `Resolver.resolve` reads a workflow hid from
 * WorkflowConfigService and caches it, as before. Its change detection is clear-aware (as Feature's):
 * the writer deletes a cleared key from the yml, so a cleared param must compare equal to an absent
 * key, or every save of an unchanged workflow would report a change and create a no-op migration.
 * WorkflowConfigService builds the params of a designer save from these keys
 * (`ConfigTypeRegistry.toParams`), on an update with the description before only: a description the
 * document no longer holds travels as null, so the yml loses it, and any other key it no longer
 * holds is not sent, as ever. The save gates, the arming and cleanup of triggers and the node types
 * stay the service's, and the node configurations keep addressing bundles and entities by name.
 * Pure: the schema class and WorkflowConfigService are reached lazily.
 */

/**
 * A setting of the workflow: a create leaves out a cleared value (null, "", false or []) and an
 * update deletes the key for it, so a yml never holds one; 0 is a value like any other.
 */
function setting(key: string): IConfigKeyRule {
    return { key, keepEmpty: "workflowEmpty", onCreate: "workflowEmpty" };
}

export const workflowConfigType = defineConfigType({
    info: configTypeInfo("workflow"),
    noun: "workflow", nounCapitalized: "Workflow",
    schema: async () => (await import("./WorkflowSchema.js")).default,
    runtime: async () => {
        const { default: WorkflowConfigService } = await import("./WorkflowConfigService.js");
        return {
            reload: () => WorkflowConfigService.getInstance().reload(),
            getById: (hid: string) => WorkflowConfigService.getInstance().getWorkflowById(hid),
        };
    },
    lifecycle: { slot: "workflow" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        keys: [
            setting("description"), setting("icon"), setting("debug"), setting("disabled"), setting("cancellable"), setting("concurrency"), setting("priority"), setting("timeout"),
            { ...setting("runAs"), reference: true },
            setting("nodes"), setting("edges"),
            // An update writes it when a migration sends it; a create never does, a designer save never sends it.
            { key: "deleted", onCreate: "omit", param: false },
        ],
        remove: "soft", changeKind: "clearAware",
    },
});
