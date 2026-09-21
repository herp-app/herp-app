import { WORKFLOW_DEFAULT_BRANCH, WORKFLOW_NODE_TYPES, WORKFLOW_TASK_SUBMIT_KEY, workflowSwitchBranches, workflowTaskButtons } from 'herp-types';

/**
 * THE single place for the designer's per-node-type behavior switches.
 * Everything the descriptor cannot express (design-time intelligence keyed by
 * node type) registers ONE entry here instead of spreading id checks across
 * the sidebar, widgets and context publishers. The ids come from the shared
 * herp-types registry — the same constants the api node classes declare, so
 * a rename breaks the build instead of silently disabling behavior.
 *
 * Design-time OUTPUT shapes are the one exception: their resolvers live in
 * nodeOutputSchemas.ts (they need the schema helpers there), keyed by the
 * same shared ids.
 */
export interface INodeTypeBehavior {
    /** The bundle/entity config binding drives entity-schema fetching and
     *  the designer's schema expansions (useEntitySchemas). */
    entityBound?: boolean;
    /** The `content` INPUT renders the entity content form in this mode. */
    contentEditMode?: 'create' | 'update';
    /** Storage shape of the entity filter builder's value: the Fetch nodes
     *  keep the IFilter wrapper the engine consumes, the scheduled-query
     *  trigger the plain mingo condition map. */
    entityFilterStorage?: 'filter' | 'conditions';
    /** `config.conditions` gets the context-path conditions builder (the
     *  conditions evaluate against the job context root at runtime). */
    conditionsBuilder?: boolean;
    /** `config.cases` gets the switch cases editor. */
    casesBuilder?: boolean;
    /** Input keys hidden from the generic inputs form because a widget's own
     *  modal edits them; their stored values are preserved on every emit. */
    hiddenInputKeys?: readonly string[];
    /** Inline user-form designer + task-buttons widget (Ask user input). */
    userForm?: boolean;
    /** Loop container publishing a typed `loop.item` (ForEach). */
    loopItemSource?: boolean;
    /** Freeform inputs publish `vars.*` context keys (Variables). */
    publishesVars?: boolean;
    /** Branch handles derived from the LIVE node config instead of the
     *  descriptor's declared list (Switch cases, Ask-user buttons). */
    configBranches?: (config: Record<string, unknown>) => string[];
}

const BEHAVIORS: Readonly<Partial<Record<string, INodeTypeBehavior>>> = {
    [WORKFLOW_NODE_TYPES.fetch]: { entityBound: true, entityFilterStorage: 'filter' },
    [WORKFLOW_NODE_TYPES.fetchList]: { entityBound: true, entityFilterStorage: 'filter' },
    [WORKFLOW_NODE_TYPES.create]: { entityBound: true, contentEditMode: 'create' },
    [WORKFLOW_NODE_TYPES.update]: { entityBound: true, contentEditMode: 'update' },
    // Entity-bound for the TARGET record the asset is attached to — the
    // binding is optional here (an asset may be created without a target),
    // the schema fetching stays the same.
    [WORKFLOW_NODE_TYPES.addAsset]: { entityBound: true },
    [WORKFLOW_NODE_TYPES.triggerScheduledQuery]: { entityFilterStorage: 'conditions' },
    [WORKFLOW_NODE_TYPES.if]: { conditionsBuilder: true },
    [WORKFLOW_NODE_TYPES.while]: { conditionsBuilder: true },
    [WORKFLOW_NODE_TYPES.switch]: {
        casesBuilder: true,
        configBranches: (config) => workflowSwitchBranches(config.cases),
    },
    [WORKFLOW_NODE_TYPES.askUser]: {
        userForm: true,
        // `initialValues` is edited through the form widget's modal.
        hiddenInputKeys: ['initialValues'],
        // The standard submit key fires "default", every other button its
        // own branch (shared herp-types button reading).
        configBranches: (config) => {
            const branches: string[] = [WORKFLOW_DEFAULT_BRANCH];
            for (const button of workflowTaskButtons(config.buttons)) {
                if (button.key !== WORKFLOW_TASK_SUBMIT_KEY && !branches.includes(button.key)) {
                    branches.push(button.key);
                }
            }
            return branches;
        },
    },
    [WORKFLOW_NODE_TYPES.forEach]: { loopItemSource: true },
    [WORKFLOW_NODE_TYPES.variables]: { publishesVars: true },
};

/** Stable identity for plain/unknown types — safe in React dep arrays. */
const NO_BEHAVIOR: INodeTypeBehavior = Object.freeze({});

/** The behavior entry of a node type — empty for plain (or unknown) types. */
export function nodeTypeBehavior(nodeTypeId: string | undefined): INodeTypeBehavior {
    return (nodeTypeId !== undefined ? BEHAVIORS[nodeTypeId] : undefined) ?? NO_BEHAVIOR;
}
