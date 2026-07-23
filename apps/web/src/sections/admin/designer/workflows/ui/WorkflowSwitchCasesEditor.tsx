import type { ISchema, IValues } from 'herp-types';
import type { Node } from 'reactflow';
import type { ConditionFieldOption } from '../nodeOutputSchemas';
import type { WorkflowNodeData } from '../workflowTypes';
import { useCallback, useMemo } from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Form from '../../../../../components/forms/Form';
import T from '../../../../../components/translation/Translation';
import { useWorkflowDesignerActions, useWorkflowEdges, useWorkflowNodes } from '../WorkflowDesignerContext';
import { conditionFieldOptions } from '../nodeOutputSchemas';
import { WorkflowConditionsBuilder } from './WorkflowConditionsEditor';

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** One entry of `config.cases` as the designer edits it (tolerant shape —
 *  the yml may carry anything). */
interface ISwitchCaseConfig {
    branch?: unknown;
    conditions?: unknown;
}

/** Hard-coded schema for the per-case branch name (a plain text field). */
const branchSchema: ISchema = {
    branch: {
        _hid: 'workflowSwitchCaseBranch',
        type: 'field',
        bundle: BUNDLE,
        fieldType: 'string',
        name: 'branch',
        label: 'Branch',
        optional: true,
    },
};

function readCases(config: Record<string, unknown>): ISwitchCaseConfig[] {
    const raw = config.cases;
    if (!Array.isArray(raw)) return [];
    return raw.map((item) => (item && typeof item === 'object' && !Array.isArray(item) ? item as ISwitchCaseConfig : {}));
}

/** Smallest free `case<k>` branch name — new cases must not collide with an
 *  existing branch handle. */
function nextBranchName(cases: ISwitchCaseConfig[]): string {
    const used = new Set(cases.map((item) => (typeof item.branch === 'string' ? item.branch : '')));
    let counter = 1;
    while (used.has(`case${counter}`)) counter++;
    return `case${counter}`;
}

type SwitchCaseRowProps = {
    index: number;
    switchCase: ISwitchCaseConfig;
    fieldOptions: ConditionFieldOption[];
    rawFormId: string;
    onPatch: (index: number, patch: Partial<ISwitchCaseConfig>) => void;
    onRemove: (index: number) => void;
};

function SwitchCaseRow({ index, switchCase, fieldOptions, rawFormId, onPatch, onRemove }: SwitchCaseRowProps) {
    const handleBranchChange = useCallback((values: IValues) => {
        onPatch(index, { branch: typeof values.branch === 'string' ? values.branch : '' });
    }, [index, onPatch]);

    const handleConditionsChange = useCallback((conditions: unknown) => {
        onPatch(index, { conditions });
    }, [index, onPatch]);

    const handleRemove = useCallback(() => {
        onRemove(index);
    }, [index, onRemove]);

    return <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
            <Box sx={{ flex: 1 }}>
                <Form
                    showSaveButton={false}
                    hid={'workflowSwitchCaseBranchEdit'}
                    key={`branch-${rawFormId}`}
                    name="workflowSwitchCaseBranchEdit"
                    schema={branchSchema}
                    values={{ _hid: '', branch: typeof switchCase.branch === 'string' ? switchCase.branch : '' }}
                    onChange={handleBranchChange}
                    publishContext={false}
                />
            </Box>
            <IconButton size="small" onClick={handleRemove} aria-label="Remove case" sx={{ mt: 0.5 }}>
                <DeleteOutlineIcon fontSize="small" />
            </IconButton>
        </Box>
        <WorkflowConditionsBuilder
            conditions={switchCase.conditions}
            onChange={handleConditionsChange}
            fieldOptions={fieldOptions}
            rawFormId={rawFormId}
        />
    </Box>;
}

/**
 * Cases editor for the Switch node's `config.cases`: per case a branch name
 * (text field — it becomes the node's branch handle) and a conditions
 * builder over grouped context paths, exactly like the If/While builder
 * (first matching case wins at runtime, evaluated against the job context
 * root). Non-matching jobs leave on "default".
 */
export default function WorkflowSwitchCasesEditor({ node }: { node: Node<WorkflowNodeData> }) {
    const { setNodeConfig } = useWorkflowDesignerActions();
    const nodes = useWorkflowNodes();
    const edges = useWorkflowEdges();

    const fieldOptions = useMemo<ConditionFieldOption[]>(
        () => conditionFieldOptions(node.id, nodes, edges),
        [node.id, nodes, edges],
    );

    const cases = useMemo<ISwitchCaseConfig[]>(() => readCases(node.data.config), [node.data.config]);

    const writeCases = useCallback((next: ISwitchCaseConfig[]) => {
        setNodeConfig(node.id, { ...node.data.config, cases: next });
    }, [setNodeConfig, node.id, node.data.config]);

    const handlePatch = useCallback((index: number, patch: Partial<ISwitchCaseConfig>) => {
        writeCases(cases.map((item, i) => (i === index ? { ...item, ...patch } : item)));
    }, [cases, writeCases]);

    const handleRemove = useCallback((index: number) => {
        writeCases(cases.filter((_, i) => i !== index));
    }, [cases, writeCases]);

    const handleAdd = useCallback(() => {
        writeCases([...cases, { branch: nextBranchName(cases), conditions: {} }]);
    }, [cases, writeCases]);

    return <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {cases.length === 0 && <Typography variant="body2" color="text.secondary">
            <T>No cases yet — every job continues on the default branch.</T>
        </Typography>}

        {cases.map((switchCase, index) => (
            <SwitchCaseRow
                // Include the count so add/remove remounts the rows — the
                // branch form and the builder's lossy verdict seed on mount,
                // and an index shift must never show a neighbor's stale state.
                key={`${node.id}-case-${index}-of-${cases.length}`}
                index={index}
                switchCase={switchCase}
                fieldOptions={fieldOptions}
                rawFormId={`${node.id}-case-${index}`}
                onPatch={handlePatch}
                onRemove={handleRemove}
            />
        ))}

        <Box>
            <Button size="small" startIcon={<AddIcon />} onClick={handleAdd}>
                <T>Add case</T>
            </Button>
        </Box>
    </Box>;
}
