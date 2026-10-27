import { WORKFLOW_NODE_TYPES, workflowSwitchBranches, workflowTaskButtonBranches } from 'herp-types';

/**
 * @file The designer's per-node-type behavior switches (entity binding, the entity content form's
 * mode and input key, condition and case builders, the inline user form in task or scan-payload
 * mode, the task-buttons editor and its button semantics per task node incl. Capture photo and
 * Scan document, config-derived branch handles), keyed by the shared herp-types node ids.
 */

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
    /** The content INPUT (`contentInputKey`) renders the entity content form in this mode. */
    contentEditMode?: 'create' | 'update';
    /** The input key the entity content form edits — default `content` (Create/Update); the
     *  Clone node's field overrides live under `set`. */
    contentInputKey?: string;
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
    /** Inline user-form designer on the node's form-schema config key:
     *  `task` — the task form a user fills in (Ask user input `formSchema`,
     *  with "Set initial values"); `payload` — the fields a printed scan code
     *  carries (Scan trigger `payloadSchema`, no prefill, plus the QR code
     *  builder). */
    userForm?: 'task' | 'payload';
    /** `config.buttons` gets the task-buttons editor: `form` buttons may
     *  submit the form values or complete without them (Ask user input);
     *  `ack` buttons only acknowledge a task without a form — no "submits
     *  values" switch, the standard button reads "OK" (Show information);
     *  `dismiss`: the standard button submits the node's fixed form, every
     *  custom button completes without values — no switch either, the node
     *  forces it (Scan code, e.g. a "No code" button). */
    taskButtons?: 'form' | 'ack' | 'dismiss';
    /** Loop container publishing a typed `loop.item` (ForEach). */
    loopItemSource?: boolean;
    /** Freeform inputs publish `vars.*` context keys (Variables). */
    publishesVars?: boolean;
    /** Branch handles derived from the LIVE node config instead of the
     *  descriptor's declared list (Switch cases, task-node buttons). */
    configBranches?: (config: Record<string, unknown>) => string[];
}

const BEHAVIORS: Readonly<Partial<Record<string, INodeTypeBehavior>>> = {
    [WORKFLOW_NODE_TYPES.fetch]: { entityBound: true, entityFilterStorage: 'filter' },
    [WORKFLOW_NODE_TYPES.fetchList]: { entityBound: true, entityFilterStorage: 'filter' },
    [WORKFLOW_NODE_TYPES.create]: { entityBound: true, contentEditMode: 'create' },
    [WORKFLOW_NODE_TYPES.update]: { entityBound: true, contentEditMode: 'update' },
    // Clone: `set` holds partial field overrides — the update-mode content form (add/remove rows).
    [WORKFLOW_NODE_TYPES.clone]: { entityBound: true, contentEditMode: 'update', contentInputKey: 'set' },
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
        userForm: 'task',
        taskButtons: 'form',
        // `initialValues` is edited through the form widget's modal.
        hiddenInputKeys: ['initialValues'],
        // The standard submit key fires "default", every other button its
        // own branch (shared herp-types button reading).
        configBranches: workflowTaskButtonBranches,
    },
    [WORKFLOW_NODE_TYPES.showInformation]: {
        taskButtons: 'ack',
        // Same button reading as Ask user: the standard key fires "default",
        // every custom acknowledge button its own branch.
        configBranches: workflowTaskButtonBranches,
    },
    [WORKFLOW_NODE_TYPES.scanCode]: {
        // Fixed code form: only the standard button submits (the node
        // forces `submit: false` on every custom button at runtime).
        taskButtons: 'dismiss',
        // Same button reading: the standard key fires "default", every
        // custom button its own branch.
        configBranches: workflowTaskButtonBranches,
    },
    [WORKFLOW_NODE_TYPES.capturePhoto]: {
        // No form: only the standard button hands over the photos (the node
        // forces `submit: false` on every custom button at runtime).
        taskButtons: 'dismiss',
        // Same button reading: the standard key fires "default", every
        // custom button its own branch.
        configBranches: workflowTaskButtonBranches,
    },
    [WORKFLOW_NODE_TYPES.scanDocument]: {
        // Same as Capture photo: only the standard button hands over the scan.
        taskButtons: 'dismiss',
        configBranches: workflowTaskButtonBranches,
    },
    // Payload fields of a printed scan code, edited with the same inline
    // form designer; the widget adds the QR code builder.
    [WORKFLOW_NODE_TYPES.triggerScan]: { userForm: 'payload' },
    [WORKFLOW_NODE_TYPES.forEach]: { loopItemSource: true },
    [WORKFLOW_NODE_TYPES.variables]: { publishesVars: true },
};

/** Stable identity for plain/unknown types — safe in React dep arrays. */
const NO_BEHAVIOR: INodeTypeBehavior = Object.freeze({});

/** The behavior entry of a node type — empty for plain (or unknown) types. */
export function nodeTypeBehavior(nodeTypeId: string | undefined): INodeTypeBehavior {
    return (nodeTypeId !== undefined ? BEHAVIORS[nodeTypeId] : undefined) ?? NO_BEHAVIOR;
}

/** The input key the entity content form edits for a node type (`content`, or the behavior's
 *  `contentInputKey`) — undefined for types without a content form. */
export function contentInputKeyOf(nodeTypeId: string | undefined): string | undefined {
    const behavior = nodeTypeBehavior(nodeTypeId);
    return behavior.contentEditMode !== undefined ? behavior.contentInputKey ?? 'content' : undefined;
}
