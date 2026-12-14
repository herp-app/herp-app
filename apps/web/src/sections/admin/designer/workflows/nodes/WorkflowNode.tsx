import type { NodeProps } from 'reactflow';
import type { INodeTypeDescriptor, WorkflowNodeData } from '../workflowTypes';
import React, { useEffect } from 'react';
import { FlowNode, Icon, StatusChip } from 'herp-ui';
import { Position, useUpdateNodeInternals } from 'reactflow';
import { NodeDisplayHandle } from '../ui/NodeDisplay';
import { branchesOf, nodeSummaryLines } from '../workflowMapping';
import { groupAccent, groupLabel } from '../utils/colorMapping';
import { useWorkflowTrace } from '../trace/WorkflowTraceContext';
import NodeTraceBadge from '../trace/NodeTraceBadge';
import { useT } from '../../../../../components/translation/Translation';
import styles from './WorkflowNode.module.css';

/**
 * @file The generic canvas node of the workflow designer on herp-ui's FlowNode: a card with the
 * kind's icon in its group colour (the kind as the icon's tooltip), the title, the author note and
 * the settings as small chips (designer, 2026-11-20). Input handle left (except triggers), one output
 * handle per branch right; several branches are spread vertically with a small label each, "true" /
 * "false" read as yes / no.
 */

/** The shown name of a branch: a condition's true / false read as yes / no. */
function branchLabel(branch: string): string {
    if (branch === 'true') return 'Yes';
    if (branch === 'false') return 'No';
    return branch;
}

export default function WorkflowNode({ id, data, selected }: NodeProps<WorkflowNodeData>) {
    const t = useT();
    const { descriptor } = data;
    const branches = branchesOf({ data });
    const multiBranch = branches.length > 1;

    // Trace mode overlay: nodes that never ran are dimmed; ran nodes carry a
    // status badge (NodeTraceBadge). Null outside trace mode.
    const trace = useWorkflowTrace();
    const traceInfo = trace?.nodeTraces.get(id);
    const dimmed = !!trace && (!traceInfo || traceInfo.runs.length === 0);

    // ReactFlow only re-measures a node's handle bounds on mount, resize or
    // type/position-prop changes. Switch nodes derive their source handles
    // from `config.cases`, so a case add/remove/rename changes the handle
    // set without resizing the node — force a re-measure after the new
    // handle DOM is committed, or edges on new branches fail to render and
    // the stored positions of the remaining handles go stale.
    const updateNodeInternals = useUpdateNodeInternals();
    const branchesKey = branches.join(' ');
    useEffect(() => {
        updateNodeInternals(id);
    }, [id, branchesKey, updateNodeInternals]);

    return (
        <>
            {!descriptor.trigger && (
                <NodeDisplayHandle type="target" position={Position.Left} group={descriptor.group} />
            )}
            <WorkflowNodePreview
                descriptor={descriptor}
                label={data.label}
                comment={data.comment}
                summaryLines={nodeSummaryLines({ data })}
                selected={selected}
                dimmed={dimmed}
                errorText={data.errors?.join(' · ')}
            />
            <NodeTraceBadge nodeId={id} />
            {branches.map((branch, index) => {
                const top = `${((index + 1) / (branches.length + 1)) * 100}%`;
                return (
                    <React.Fragment key={branch}>
                        <NodeDisplayHandle
                            type="source"
                            position={Position.Right}
                            id={branch}
                            group={descriptor.group}
                            style={multiBranch ? { top } : undefined}
                        />
                        {multiBranch && (
                            <span className={styles.branch} style={{ top }}>{t(branchLabel(branch))}</span>
                        )}
                    </React.Fragment>
                );
            })}
        </>
    );
}

/** Handle-less face of a node type — canvas body and palette entry. */
export function WorkflowNodePreview(props: {
    descriptor: INodeTypeDescriptor;
    label?: string;
    /** Author note (the "why") — shown under the label. */
    comment?: string;
    /** Resolved config summary lines (see nodeSummaryLines). */
    summaryLines?: string[];
    /** Palette entry: no settings chips. */
    small?: boolean;
    selected?: boolean;
    dimmed?: boolean;
    errorText?: string;
}) {
    const t = useT();
    const { descriptor, label, comment, summaryLines, small, selected, dimmed, errorText } = props;
    const lines = small ? [] : (summaryLines ?? []);

    return (
        <FlowNode
            icon={descriptor.icon ?? 'adjust'}
            color={groupAccent(descriptor.group)}
            kind={t(groupLabel(descriptor.group))}
            title={label ?? t(descriptor.label)}
            comment={comment}
            details={lines.length > 0
                ? lines.map((line, index) => (
                    <StatusChip key={index} label={line} icon={<Icon name="settings" size="sm" />} className={styles.detail} />
                ))
                : undefined}
            selected={selected}
            dimmed={dimmed}
            error={errorText ? t(errorText) : undefined}
        />
    );
}
