import { Box, Tab, Tabs } from '@mui/material';
import { useState } from 'react';
import T from '../../../../components/translation/Translation';
import WorkflowSidebarMetaForm from './ui/WorkflowSidebarMetaForm';
import WorkflowSidebarNodeEdit from './ui/WorkflowSidebarNodeEdit';
import NodeSelector from './ui/NodeSelector';
import { useWorkflowSelectedNode } from './WorkflowDesignerContext';

enum TabValues {
    workflowConfigurationForm = 0,
    availableNodes = 1,
}

export default function WorkflowDesignerSidebar() {
    const [activeTab, setActiveTab] = useState<TabValues>(TabValues.workflowConfigurationForm);
    const selectedNode = useWorkflowSelectedNode();

    const handleChange = (event: React.SyntheticEvent, newValue: TabValues) => {
        setActiveTab(newValue);
    };

    if (selectedNode) {
        return <WorkflowSidebarNodeEdit key={selectedNode.id} node={selectedNode} />;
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
        </Tabs>

        <TabPanel index={TabValues.workflowConfigurationForm} value={activeTab}>
            <WorkflowSidebarMetaForm />
        </TabPanel>
        <TabPanel index={TabValues.availableNodes} value={activeTab}>
            <NodeSelector />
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
