import { Box, Tab, Tabs} from "@mui/material";
import { useState } from "react";
import DataObjectIcon from '@mui/icons-material/DataObject';
import SettingsIcon from '@mui/icons-material/Settings';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import PillContextDataSelect from "./PillContextDataSelect";
import PillDateSelect from "./PillDateSelect";
import { IField } from "../../IFields";
import { ISchema } from "../../ISchema";

enum TabValues {
    data = 0,
    dates = 1,
    utils = 2,
}

export type PillSelectorProps = {
    acceptData: ISchema | IField;
}

export default function PillSelector(props: PillSelectorProps) {
    const [activeTab, setActiveTab] = useState<TabValues>(TabValues.data);
    const handleChange = (event: React.SyntheticEvent, newValue: TabValues) => {
        setActiveTab(newValue);
    };



    return <Box>
        
    <Tabs value={activeTab} onChange={handleChange} aria-label={"Form edit"}>
        <Tab
            icon={<DataObjectIcon />}
            // label={<T>Data</T>} 
            value={TabValues.data} 
        />
        <Tab
            icon={<CalendarMonthIcon />}
            // label={<T>Dates</T>} 
            value={TabValues.dates} 
        />
        <Tab
            icon={<SettingsIcon />}
            // label={<T>Utils</T>} 
            value={TabValues.utils} 
        />
    </Tabs>

    <TabPanel index={TabValues.data} value={activeTab}>
        <PillContextDataSelect {...props} />
    </TabPanel>
    <TabPanel index={TabValues.dates} value={activeTab}>
        <PillDateSelect {...props} />
    </TabPanel>
    <TabPanel index={TabValues.utils} value={activeTab}>
        utils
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


