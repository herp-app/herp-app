import type { ReactNode } from 'react';
import { Chip, Tab, Tabs } from '@mui/material';
import React, { useEffect, useState } from 'react';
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
    tabButtons: Array<{label: string; errors: number}>;
    tabPanels: Array<{label: string; children: ReactNode}>;
    label: string;
}
export function LayoutTabsRaw(props: LayoutTabsRawProps) {
    const t = useT();
    const {tabButtons, label,  tabPanels} = props;
    const [activeTab, setActiveTab] = useState<number>(0);

    const handleChange = (event: React.SyntheticEvent, newValue: number) => {
        setActiveTab(newValue);
    };

    useEffect(() => {
        const index = tabButtons.findIndex(items => items.errors > 0);
        if (index >= 0) {
            setActiveTab(index);
        }
    }, [tabButtons, setActiveTab])

    return <>
    <Tabs value={activeTab} onChange={handleChange} aria-label={label}>
        {tabButtons.map((item, key) => {

            return <Tab
                key={item.label}
                label={t(item.label)}
                value={key}
                icon={item.errors > 0 ? <Chip label={item.errors} size="small" color="error" sx={{ml: 2}} /> : undefined}
                iconPosition="end"
            />
        })}
    </Tabs>

    {tabPanels.map((item, key) => <TabPanel key={item.label} index={key} value={activeTab}>
       {item.children}
    </TabPanel>)}
    </>
}
