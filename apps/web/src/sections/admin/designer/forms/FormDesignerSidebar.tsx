import { Box, Tab, Tabs} from "@mui/material";
import {useFormDesignerState } from "./FormDesignerContext";
import FormDesignerSidebarFieldEdit from "./FormDesignerSidebarFieldEdit";
import FormDesignerSidebarNewField from "./FormDesignerSidbarNewField";
import { useState } from "react";
import T from "../../../../components/translation/Translation";
import FormDesignerSidebarExistingField from "./FormDesignerSidbarExistingField";

enum TabValues {
    existingFields = 0,
    newFields = 1,
}

export default function FormDesignerSidebar() {
    const {editFieldById, designerMode} = useFormDesignerState();
    const [activeTab, setActiveTab] = useState<TabValues>(TabValues.existingFields);

    const handleChange = (event: React.SyntheticEvent, newValue: TabValues) => {
        setActiveTab(newValue);
    };

    if (designerMode === "layout") {
        return null;
    }

    if (editFieldById) {
        return <FormDesignerSidebarFieldEdit />
    }

    return <Box>

        <Tabs value={activeTab} onChange={handleChange} aria-label={"Form edit"}>
            <Tab
                label={<T>Existing Fields</T>}
                value={TabValues.existingFields}
            />
            <Tab
                label={<T>New Fields</T>}
                value={TabValues.newFields}
            />
        </Tabs>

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