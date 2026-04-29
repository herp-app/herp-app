import type { ReactNode } from 'react';
import { Tab, Tabs } from '@mui/material';
import React, { useState } from 'react';
import { Box } from "@mui/system";
import { useT } from "../../translation/Translation";


interface TabPanelProps {
    children?: React.ReactNode;
    index: number;
    value: number;
}

function TabPanel(props: TabPanelProps) {
    const { children, value, index, ...other } = props;

    return (
        <Box
        role="tabpanel"
        hidden={value !== index}
        id={`simple-tabpanel-${index}`}
        aria-labelledby={`simple-tab-${index}`}
        {...other}
        sx={{
            display: value === index ? "block" : "none",
        }}
        >
        {children}
        </Box>
    );
}

type LayoutTabsRawProps = {
    tabButtons: Array<{label: string}>;
    tabPanels: Array<{label: string; children: ReactNode}>;
    label: string;
}
export function LayoutTabsRaw(props: LayoutTabsRawProps) {
    const t = useT();
    const {tabButtons, label, tabPanels} = props;
    const [activeTab, setActiveTab] = useState<number>(0);

    const handleChange = (event: React.SyntheticEvent, newValue: number) => {
        setActiveTab(newValue);
    };

    return <>
    <Tabs value={activeTab} onChange={handleChange} aria-label={label}>
        {tabButtons.map((item, key) => (
            <Tab key={item.label} label={t(item.label)} value={key} />
        ))}
    </Tabs>

    {tabPanels.map((item, key) => <TabPanel key={item.label} index={key} value={activeTab}>
       {item.children}
    </TabPanel>)}
    </>
}
