import type { Node } from 'reactflow';
import type { IDataInputScope, IFieldKeyValue, ISchema, IValues } from 'herp-types';
import type { WorkflowNodeData } from '../workflowTypes';
import { useCallback } from 'react';
import { Typography } from '@mui/material';
import Form from '../../../../../components/forms/Form';
import LayoutFieldset from '../../../../../components/layout/components/LayoutFieldset';
import T from '../../../../../components/translation/Translation';
import { ConfigContext } from '../../../../../app/dataContext/ConfigContext';
import { useWorkflowDesignerActions, useWorkflowRestoreVersion } from '../WorkflowDesignerContext';
import { workflowNodeEditContracts } from '../workflowContracts';

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** Pill picker scope for node inputs: workflow context, dates, current user. */
const NODE_INPUT_SCOPE: IDataInputScope = {
    pillTypes: ['context', 'date', 'user'],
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
    const { setNodeConfig, setNodeInputs } = useWorkflowDesignerActions();
    // Undo/redo replaces node.data wholesale — bump the forms' resetSignal
    // so the mounted field atoms re-seed with the restored values instead
    // of re-applying the stale pre-undo state on the next keystroke.
    const restoreVersion = useWorkflowRestoreVersion();
    const { descriptor, touched } = node.data;

    const configSchema = descriptor.configurationSchema;
    const hasConfigSchema = !!configSchema && Object.keys(configSchema).length > 0;
    const inputSchema = descriptor.inputSchema;
    const hasInputSchema = !!inputSchema && Object.keys(inputSchema).length > 0;

    const handleConfigChange = useCallback((values: IValues) => {
        setNodeConfig(node.id, stripFormHid(values));
    }, [node.id, setNodeConfig]);

    const handleInputsChange = useCallback((values: IValues) => {
        setNodeInputs(node.id, stripFormHid(values));
    }, [node.id, setNodeInputs]);

    const handleFreeformInputsChange = useCallback((values: IValues) => {
        const inputs = values.inputs;
        setNodeInputs(node.id, (inputs && typeof inputs === 'object' ? inputs : {}) as Record<string, unknown>);
    }, [node.id, setNodeInputs]);

    return <ConfigContext provides={workflowNodeEditContracts}>
        <Typography variant="h4"><T>{node.data.label ?? descriptor.label}</T></Typography>

        {hasConfigSchema && <LayoutFieldset label="Configuration" _hid={'configuration'}>
            <Form
                hid={'workflowNodeConfigurationEdit'}
                key={`config-${node.id}`}
                name="workflowNodeConfigurationEdit"
                schema={configSchema}
                values={{ _hid: '', ...node.data.config }}
                onChange={handleConfigChange}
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
        </LayoutFieldset>}

        {descriptor.freeformInputs && <LayoutFieldset label="Inputs" _hid={'inputs'}>
            <Form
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
            <Form
                hid={'workflowNodeInputsEdit'}
                key={`inputs-${node.id}`}
                name="workflowNodeInputsEdit"
                schema={inputSchema}
                values={{ _hid: '', ...node.data.inputs }}
                onChange={handleInputsChange}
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
        </LayoutFieldset>}
    </ConfigContext>;
}
