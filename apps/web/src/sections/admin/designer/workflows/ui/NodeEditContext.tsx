import type { WorkflowNodeData } from '../workflowTypes';
import React, { createContext, useContext, useMemo } from 'react';

/**
 * `{ nodeTypeId, config }` of the node currently edited in the sidebar.
 *
 * Input-form widgets sometimes need the SIBLING config form's values — e.g.
 * the entity content editor needs `config.bundle`/`config.entity` to resolve
 * the entity schema, but it renders inside the INPUTS <Form> where those keys
 * do not exist. The overrides array stays module-level stable (new component
 * identities per render would remount the widgets); this context, not
 * closures, delivers the per-node data.
 */
export interface INodeEditContextValue {
    /** Node type registry id of the edited node (`descriptor.id`),
     *  e.g. `workflow/data/create`. */
    nodeTypeId: string;
    /** The edited node's current config values (live — follows config-form
     *  edits without a save round-trip). */
    config: WorkflowNodeData['config'];
}

const NodeEditContext = createContext<INodeEditContextValue | undefined>(undefined);

export function NodeEditProvider(props: {
    nodeTypeId: string;
    config: WorkflowNodeData['config'];
    children: React.ReactNode;
}) {
    const { nodeTypeId, config, children } = props;
    const value = useMemo<INodeEditContextValue>(() => ({ nodeTypeId, config }), [nodeTypeId, config]);
    return <NodeEditContext.Provider value={value}>{children}</NodeEditContext.Provider>;
}

/** The edited node's `{ nodeTypeId, config }`; `undefined` outside the
 *  sidebar's node-edit forms. */
export function useNodeEdit(): INodeEditContextValue | undefined {
    return useContext(NodeEditContext);
}
