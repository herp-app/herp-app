import type { ComponentType } from 'react';
import type { Node } from 'reactflow';
import type { IDataInputScope, IFieldKeyValue, IFieldsInputWidgetProps, ISchema, IValues } from 'herp-types';
import type { IFormOverrides } from '../../../../../components/forms/FormInterfaces';
import type { WorkflowNodeData } from '../workflowTypes';
import { useCallback, useMemo } from 'react';
import { Button, TextField, Typography } from '@mui/material';
import LogoutIcon from '@mui/icons-material/Logout';
import Form from '../../../../../components/forms/Form';
import LayoutFieldset from '../../../../../components/layout/components/LayoutFieldset';
import T, { useT } from '../../../../../components/translation/Translation';
import { ConfigContext } from '../../../../../app/dataContext/ConfigContext';
import { useWorkflowDesignerActions, useWorkflowNodes, useWorkflowRestoreVersion } from '../WorkflowDesignerContext';
import { ASK_USER_NODE_TYPE_ID, IF_NODE_TYPE_ID, SWITCH_NODE_TYPE_ID, WHILE_NODE_TYPE_ID } from '../workflowMapping';
import { workflowNodeEditContracts } from '../workflowContracts';
import WorkflowConditionsEditor from './WorkflowConditionsEditor';
import WorkflowSwitchCasesEditor from './WorkflowSwitchCasesEditor';
import WorkflowEntityReferenceWidget from './WorkflowEntityReferenceWidget';
import WorkflowEntityContentWidget, { ENTITY_CONTENT_NODE_TYPES } from './WorkflowEntityContentWidget';
import WorkflowEntityFilterWidget, { FETCH_LIST_NODE_TYPE, FETCH_NODE_TYPE } from './WorkflowEntityFilterWidget';
import WorkflowFormSchemaWidget from './WorkflowFormSchemaWidget';
import WorkflowTaskButtonsWidget from './WorkflowTaskButtonsWidget';
import FieldReferenceMenu from '../../../../../components/fields/inputWidgets/reference/FieldReferenceMenu';
import { NodeEditProvider } from './NodeEditContext';

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** Pill picker scope for node inputs: workflow context, dates, current user. */
const NODE_INPUT_SCOPE: IDataInputScope = {
    pillTypes: ['context', 'date', 'user'],
};

/**
 * Node CONFIG form overrides. The bundle/entity NAME bindings of the data
 * nodes and contentEvent/scheduledQuery triggers render through the STANDARD
 * reference widget (their descriptor fields are `reference` fields with
 * `options.valueKey: 'name'`); only `entity` needs a thin wrapper that scopes
 * the options to the sibling `bundle` value (see WorkflowEntityReferenceWidget
 * for why that cannot be a pure-config filter).
 * The `conditions` override only ever renders for the scheduled-query trigger:
 * If/While/Switch remove their conditions/cases keys from the generic config
 * schema (dedicated builders above), and the entity filter widget falls back
 * to the raw editor for any foreign node type anyway.
 * Module-level constant: new component identities per render would remount
 * the widgets (see the memoisation note in WidgetConfigurator).
 */
const CONFIG_FORM_OVERRIDES: IFormOverrides = {
    componentByPath: [
        [/^entity$/, WorkflowEntityReferenceWidget],
        [/^conditions$/, WorkflowEntityFilterWidget],
        // Ask-user-input inline form designer; falls back to the raw editor
        // for any other node type carrying a `formSchema` config key (the
        // widget gates on NodeEditContext's nodeTypeId itself).
        [/^formSchema$/, WorkflowFormSchemaWidget],
        // Menu references (Navigate node) pick from the shared menu tree
        // chooser instead of the generic reference autocomplete. Cast: the
        // widget is typed for a string Menu-reference value, narrower than
        // the override registry's props (same convention as EntityForm).
        [/^menu$/, FieldReferenceMenu as unknown as ComponentType<IFieldsInputWidgetProps<unknown>>],
        // Ask-user dialog buttons (sortable, branch per custom button); the
        // widget gates on the node type itself.
        [/^buttons$/, WorkflowTaskButtonsWidget],
    ],
};

/**
 * Entity content form for the Create/Update data nodes' `content` input —
 * only their inputs form receives this override (selected per node type
 * below); every other node keeps the default widget chain. Module-level
 * constant for the same remount reasoning as CONFIG_FORM_OVERRIDES.
 */
const ENTITY_CONTENT_FORM_OVERRIDES: IFormOverrides = {
    componentByPath: [
        [/^content$/, WorkflowEntityContentWidget],
    ],
};

/** Entity filter builder for the Fetch node's `filter` input (selected per
 *  node type below). Module-level constant for the same remount reasoning. */
const FETCH_INPUTS_FORM_OVERRIDES: IFormOverrides = {
    componentByPath: [
        [/^filter$/, WorkflowEntityFilterWidget],
    ],
};

/** Hard-coded schema for the freeform key/value inputs editor. */
const freeformInputsSchema: ISchema = {
    inputs: {
        _hid: 'workflowNodeFreeformInputs',
        type: 'field',
        bundle: BUNDLE,
        fieldType: 'keyValue',
        name: 'inputs',
        label: 'Inputs',
        optional: true,
        items: {
            _hid: 'workflowNodeFreeformInputsItem',
            type: 'field',
            bundle: BUNDLE,
            fieldType: 'unknown',
            name: 'value',
            label: 'Value',
            optional: true,
        },
    } satisfies IFieldKeyValue,
};

/** Strip the form's `_hid` carrier before handing values to the store. */
function stripFormHid(values: IValues): Record<string, unknown> {
    const { _hid: _drop, ...rest } = values;
    return rest;
}

type WorkflowSidebarNodeEditProps = {
    node: Node<WorkflowNodeData>;
};

export default function WorkflowSidebarNodeEdit(props: WorkflowSidebarNodeEditProps) {
    const { node } = props;
    const { setNodeConfig, setNodeInputs, setNodeAnnotations, reparentNode } = useWorkflowDesignerActions();
    const t = useT();
    const nodes = useWorkflowNodes();
    // Undo/redo replaces node.data wholesale — bump the forms' resetSignal
    // so the mounted field atoms re-seed with the restored values instead
    // of re-applying the stale pre-undo state on the next keystroke.
    const restoreVersion = useWorkflowRestoreVersion();
    const { descriptor, touched } = node.data;

    const configSchema = descriptor.configurationSchema;
    // Conditions builder: nodes whose conditions evaluate against the JOB
    // CONTEXT ROOT (If/While — context paths / computed keys). The
    // scheduled-query trigger also has a `conditions` config key, but it
    // matches CONTENT records — its conditions stay in the generic config
    // form.
    const hasConditionsBuilder = !!configSchema && 'conditions' in configSchema
        && (descriptor.id === IF_NODE_TYPE_ID || descriptor.id === WHILE_NODE_TYPE_ID);
    // Switch: per-case conditions builder + branch name instead of the
    // generic (JSON-ish) cases editing.
    const hasCasesBuilder = !!configSchema && 'cases' in configSchema && descriptor.id === SWITCH_NODE_TYPE_ID;
    // The builders own their keys — the generic config form renders the
    // REMAINING keys (e.g. While's maxIterations), not a duplicate raw
    // conditions/cases field next to a builder.
    const genericConfigSchema = useMemo<ISchema | undefined>(() => {
        if (!configSchema) return undefined;
        if (!hasConditionsBuilder && !hasCasesBuilder) return configSchema;
        const rest: ISchema = { ...configSchema };
        if (hasConditionsBuilder) delete rest.conditions;
        if (hasCasesBuilder) delete rest.cases;
        return rest;
    }, [configSchema, hasConditionsBuilder, hasCasesBuilder]);
    const hasConfigSchema = !!genericConfigSchema && Object.keys(genericConfigSchema).length > 0;
    // Ask-user: `initialValues` is edited through the form widget's
    // "Set initial values" modal — hide the raw input field.
    const inputSchema = useMemo<ISchema | undefined>(() => {
        if (!descriptor.inputSchema) return undefined;
        if (descriptor.id !== ASK_USER_NODE_TYPE_ID) return descriptor.inputSchema;
        const { initialValues: _hidden, ...rest } = descriptor.inputSchema;
        return rest as ISchema;
    }, [descriptor.inputSchema, descriptor.id]);
    const hasInputSchema = !!inputSchema && Object.keys(inputSchema).length > 0;
    // Entity content form for exactly the create/update data nodes, entity
    // filter builder for the fetch node — all referenced values are
    // module-stable, so the chosen overrides identity never changes for a
    // given node type.
    const inputsFormOverrides = ENTITY_CONTENT_NODE_TYPES.includes(descriptor.id)
        ? ENTITY_CONTENT_FORM_OVERRIDES
        : descriptor.id === FETCH_NODE_TYPE || descriptor.id === FETCH_LIST_NODE_TYPE
            ? FETCH_INPUTS_FORM_OVERRIDES
            : undefined;

    // extent:'parent' makes dragging OUT of a loop container impossible —
    // leaving the loop is an explicit action (position becomes absolute,
    // right of the container).
    const handleLeaveContainer = useCallback(() => {
        if (!node.parentNode) return;
        const container = nodes.find((n) => n.id === node.parentNode);
        const width = container && typeof container.style?.width === 'number' ? container.style.width : 480;
        const position = container
            ? { x: container.position.x + width + 60, y: container.position.y }
            : node.position;
        reparentNode(node.id, undefined, position);
    }, [node, nodes, reparentNode]);

    const handleConfigChange = useCallback((values: IValues) => {
        const next = stripFormHid(values);
        // The generic form does not carry the keys a builder owns — preserve
        // them across setNodeConfig's replace semantics, otherwise editing
        // e.g. maxIterations would silently delete the node's conditions.
        if (hasConditionsBuilder && node.data.config.conditions !== undefined) {
            next.conditions = node.data.config.conditions;
        }
        if (hasCasesBuilder && node.data.config.cases !== undefined) {
            next.cases = node.data.config.cases;
        }
        setNodeConfig(node.id, next);
    }, [node.id, node.data.config.conditions, node.data.config.cases, hasConditionsBuilder, hasCasesBuilder, setNodeConfig]);

    const handleInputsChange = useCallback((values: IValues) => {
        const next = stripFormHid(values);
        // The inputs form does not carry `initialValues` (edited through the
        // form widget's modal, hidden from the schema above) — preserve it
        // across setNodeInputs' replace semantics, otherwise editing e.g.
        // the title would silently delete the node's prefill.
        if (descriptor.id === ASK_USER_NODE_TYPE_ID && node.data.inputs.initialValues !== undefined) {
            next.initialValues = node.data.inputs.initialValues;
        }
        setNodeInputs(node.id, next);
    }, [node.id, node.data.inputs.initialValues, descriptor.id, setNodeInputs]);

    const handleFreeformInputsChange = useCallback((values: IValues) => {
        const inputs = values.inputs;
        setNodeInputs(node.id, (inputs && typeof inputs === 'object' ? inputs : {}) as Record<string, unknown>);
    }, [node.id, setNodeInputs]);

    return <ConfigContext provides={workflowNodeEditContracts}>
        <Typography variant="h4"><T>{node.data.label ?? descriptor.label}</T></Typography>

        {/* Instance label (falls back to the node type's) + author note
            shown on the canvas — the "why" of this node. */}
        <TextField
            key={`label-${node.id}`}
            size="small"
            fullWidth
            label={t('Label')}
            placeholder={descriptor.label}
            defaultValue={node.data.label ?? ''}
            onChange={(event) => setNodeAnnotations(node.id, { label: event.target.value })}
            sx={{ mt: 1 }}
        />
        <TextField
            key={`comment-${node.id}`}
            size="small"
            fullWidth
            multiline
            maxRows={3}
            label={t('Comment')}
            placeholder={t('Why does this node exist?')}
            defaultValue={node.data.comment ?? ''}
            onChange={(event) => setNodeAnnotations(node.id, { comment: event.target.value })}
            sx={{ my: 1 }}
        />

        {node.parentNode && (
            <Button
                size="small"
                startIcon={<LogoutIcon />}
                onClick={handleLeaveContainer}
                sx={{ mb: 1 }}
            >
                <T>Remove from loop</T>
            </Button>
        )}

        {descriptor.freeformInputs && <LayoutFieldset label="Inputs" _hid={'inputs'}>
            <Form
                showSaveButton={false}
                hid={'workflowNodeInputsEdit'}
                key={`inputs-${node.id}`}
                name="workflowNodeInputsEdit"
                schema={freeformInputsSchema}
                values={{ _hid: '', inputs: node.data.inputs }}
                onChange={handleFreeformInputsChange}
                publishContext={false}
                allowDataInput
                resetSignal={restoreVersion}
                configuration={{
                    dataInputScope: NODE_INPUT_SCOPE,
                }}
            />
        </LayoutFieldset>}

        {!descriptor.freeformInputs && hasInputSchema && <LayoutFieldset label="Inputs" _hid={'inputs'}>
            <NodeEditProvider nodeTypeId={descriptor.id} config={node.data.config} nodeId={node.id} inputs={node.data.inputs}>
                <Form
                    showSaveButton={false}
                    hid={'workflowNodeInputsEdit'}
                    key={`inputs-${node.id}`}
                    name="workflowNodeInputsEdit"
                    schema={inputSchema}
                    values={{ _hid: '', ...node.data.inputs }}
                    onChange={handleInputsChange}
                    overrides={inputsFormOverrides}
                    publishContext={false}
                    allowDataInput
                    resetSignal={restoreVersion}
                    configuration={{
                        dataInputScope: NODE_INPUT_SCOPE,
                        showErrors: touched,
                        validateOnLoad: touched,
                        emitInvalidValues: true,
                    }}
                />
            </NodeEditProvider>
        </LayoutFieldset>}

        {hasConditionsBuilder && <LayoutFieldset label="Conditions" _hid={'conditions'}>
            <WorkflowConditionsEditor key={`conditions-${node.id}`} node={node} />
        </LayoutFieldset>}

        {hasCasesBuilder && <LayoutFieldset label="Cases" _hid={'cases'}>
            <WorkflowSwitchCasesEditor key={`cases-${node.id}`} node={node} />
        </LayoutFieldset>}

        {hasConfigSchema && <LayoutFieldset label="Configuration" _hid={'configuration'}>
            {/* NodeEditProvider: config-form widgets that need the SIBLING
                config values (the scheduled-query conditions builder reads
                the live bundle/entity binding) — same delivery as the inputs
                form above. */}
            <NodeEditProvider nodeTypeId={descriptor.id} config={node.data.config} nodeId={node.id} inputs={node.data.inputs}>
                <Form
                    showSaveButton={false}
                    hid={'workflowNodeConfigurationEdit'}
                    key={`config-${node.id}`}
                    name="workflowNodeConfigurationEdit"
                    schema={genericConfigSchema}
                    values={{ _hid: '', ...node.data.config }}
                    onChange={handleConfigChange}
                    overrides={CONFIG_FORM_OVERRIDES}
                    publishContext={false}
                    resetSignal={restoreVersion}
                    configuration={{
                        showErrors: touched,
                        validateOnLoad: touched,
                        // Node config is design-time draft state: keep currently
                        // invalid values in the onChange payload — the replace
                        // semantics of setNodeConfig would otherwise silently
                        // delete the previously valid value (for a switch node
                        // even config.cases, collapsing its branch handles).
                        emitInvalidValues: true,
                    }}
                />
            </NodeEditProvider>
        </LayoutFieldset>}
    </ConfigContext>;
}
