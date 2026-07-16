import { Box, Tab, Tabs } from '@mui/material';
import { useState } from 'react';
import T from '../../../../components/translation/Translation';
import WorkflowSidebarMetaForm from './ui/WorkflowSidebarMetaForm';
import WorkflowSidebarNodeEdit from './ui/WorkflowSidebarNodeEdit';
import WorkflowSidebarPlaceholderPicker from './ui/WorkflowSidebarPlaceholderPicker';
import NodeSelector from './ui/NodeSelector';
import WorkflowRunsPanel from './trace/WorkflowRunsPanel';
import WorkflowTraceSidebar from './trace/WorkflowTraceSidebar';
import { useWorkflowSelectedNode, useWorkflowSelectedNodeId, useWorkflowTraceJobId } from './WorkflowDesignerContext';
import { placeholderKindOf } from './workflowMapping';

enum TabValues {
    workflowConfigurationForm = 0,
    availableNodes = 1,
    runs = 2,
}

export default function WorkflowDesignerSidebar() {
    const [activeTab, setActiveTab] = useState<TabValues>(TabValues.workflowConfigurationForm);
    const selectedNode = useWorkflowSelectedNode();
    const selectedNodeId = useWorkflowSelectedNodeId();
    const traceJobId = useWorkflowTraceJobId();

    const handleChange = (event: React.SyntheticEvent, newValue: TabValues) => {
        setActiveTab(newValue);
    };

    // Trace mode replaces the whole sidebar: job summary + per-node runs.
    if (traceJobId) {
        return <WorkflowTraceSidebar />;
    }

    if (selectedNode) {
        return <WorkflowSidebarNodeEdit key={selectedNode.id} node={selectedNode} />;
    }

    // A selected empty-state placeholder shows the fitting node picker.
    const placeholderKind = placeholderKindOf(selectedNodeId);
    if (placeholderKind) {
        return <WorkflowSidebarPlaceholderPicker key={placeholderKind} kind={placeholderKind} />;
    }

    return <Box>
        <Tabs value={activeTab} onChange={handleChange} aria-label={'Workflow edit'}>
            <Tab
                label={<T>Configuration</T>}
                value={TabValues.workflowConfigurationForm}
            />
            <Tab
                label={<T>Nodes</T>}
                value={TabValues.availableNodes}
            />
            <Tab
                label={<T>Runs</T>}
                value={TabValues.runs}
            />
        </Tabs>

        <TabPanel index={TabValues.workflowConfigurationForm} value={activeTab}>
            <WorkflowSidebarMetaForm />
        </TabPanel>
        <TabPanel index={TabValues.availableNodes} value={activeTab}>
            <NodeSelector />
        </TabPanel>
        <TabPanel index={TabValues.runs} value={activeTab}>
            <WorkflowRunsPanel />
        </TabPanel>
    </Box>;
}

interface TabPanelProps {
    children?: React.ReactNode;
    index: number;
    value: number;
}

function TabPanel(props: TabPanelProps) {
    const { children, value, index, ...other } = props;

    return (
        <div
            role="tabpanel"
            hidden={value !== index}
            id={`workflow-sidebar-tabpanel-${index}`}
            aria-labelledby={`workflow-sidebar-tab-${index}`}
            {...other}
        >
            {value === index && (
                <Box>
                    {children}
                </Box>
            )}
        </div>
    );
}
