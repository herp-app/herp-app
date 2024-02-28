import { Box, Tab, Tabs} from "@mui/material";
import { useMemo, useState } from "react";
import T from "../../../../components/translation/Translation";
import WorkflowSidebarNodes from "./ui/WorkflowSidebarNodes";
import WorkflowSidebarFormEdit from "./ui/WorkflowSidebarFormEdit";
import { useWorkflowDesignerState } from "./WorkflowDesignerContext";
import WorkflowSidebarNodeEdit from "./ui/WorkflowSidebarNodeEdit";
import { NodeType } from "./nodes/NodeRegistry";
enum TabValues {
    workflowConfigurationForm = 0,
    availableNodes = 1,
}

export default function WorkflowDesignerSidebar() {
    const [activeTab, setActiveTab] = useState<TabValues>(TabValues.workflowConfigurationForm);
    const {nodes} = useWorkflowDesignerState();
    const handleChange = (event: React.SyntheticEvent, newValue: TabValues) => {
        setActiveTab(newValue);
    };

    const selectedNode = useMemo(() => {
        return nodes.find(n => n.selected);
    }, [nodes]);

    if (selectedNode && ![NodeType.add, NodeType.select].includes(selectedNode.type ? selectedNode.type : NodeType.add)) {
        return <WorkflowSidebarNodeEdit key={selectedNode.id} node={selectedNode} />;
    }


    return <Box>
        
        <Tabs value={activeTab} onChange={handleChange} aria-label={"Form edit"}>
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
            <WorkflowSidebarFormEdit />
        </TabPanel>
        <TabPanel index={TabValues.availableNodes} value={activeTab}>
            <WorkflowSidebarNodes />
        </TabPanel>
    </Box>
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
        id={`simple-tabpanel-${index}`}
        aria-labelledby={`simple-tab-${index}`}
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