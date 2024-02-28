import { Box, Tab, Tabs} from "@mui/material";
import {useFormDesignerState } from "./FormDesignerContext";
import FormDesignerSidebarFieldEdit from "./FormDesignerSidebarFieldEdit";
import FormDesignerSidebarNewField from "./FormDesignerSidbarNewField";
import { useState } from "react";
import T from "../../../../components/translation/Translation";
import FormDesignerSidebarFormEdit from "./FormDesignerSidebarFormEdit";
import FormDesignerSidebarExistingField from "./FormDesignerSidbarExistingField";

enum TabValues {
    formSettings = 0,
    newFields = 1,
    existingFields = 2,
}

export default function FormDesignerSidebar() {
    const {editFieldById} = useFormDesignerState();
    const [activeTab, setActiveTab] = useState<TabValues>(TabValues.formSettings);

    const handleChange = (event: React.SyntheticEvent, newValue: TabValues) => {
        setActiveTab(newValue);
    };

    if (editFieldById) {
        return <FormDesignerSidebarFieldEdit />
    }

    return <Box>
        
        <Tabs value={activeTab} onChange={handleChange} aria-label={"Form edit"}>
            <Tab
                label={<T>Form Settings</T>} 
                value={TabValues.formSettings} 
            />
            <Tab
                label={<T>Existing Fields</T>} 
                value={TabValues.existingFields} 
            />
            <Tab
                label={<T>New Fields</T>} 
                value={TabValues.newFields} 
            />
        </Tabs>

        <TabPanel index={TabValues.formSettings} value={activeTab}>
            <FormDesignerSidebarFormEdit />
        </TabPanel>

        <TabPanel index={TabValues.existingFields} value={activeTab}>
            <FormDesignerSidebarExistingField />
        </TabPanel>

        <TabPanel index={TabValues.newFields} value={activeTab}>
            <FormDesignerSidebarNewField />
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