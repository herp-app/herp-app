import type { ReactNode } from 'react';
import type { ILayoutComponentTabs, ILayoutElementWithRegion, ILayoutRow } from 'herp-types';
import { Chip, Grid, Tab,  Tabs,  Typography } from '@mui/material';
import React, { useEffect, useMemo, useState } from 'react';
import Column from "../Column";
import { getUntrackedObject } from "react-tracked";
import { FormLayoutFormInfoProvider, useLayoutFormInfo, useLayoutFormInfoDispatch } from "../LayoutFormInfoContext";
import { useFormState } from "../../forms/formContext/FormContext";
import { Box } from "@mui/system";
import { t } from "../../translation/Translation";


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

type Props = {
    tabs: ILayoutComponentTabs;
    columns: ILayoutRow["columns"];
    elements: Array<ILayoutElementWithRegion>;
}

export default function LayoutTabs (props: Props) {
    const { tabs, elements } = props;
    const tabsUntracked = getUntrackedObject(tabs);
    const tabItems: Array<string> = useMemo(() => tabsUntracked ? tabsUntracked.tabItems : [], [tabsUntracked]);
    const columnsUntracked = getUntrackedObject(props.columns);
    const columns = columnsUntracked ? columnsUntracked : [];
    const dispatch = useLayoutFormInfoDispatch();

    const [tabButtons, setTabButtons] = useState<Array<{label: string; errors: number}>>([]);

    useEffect(() => {
        setTabButtons(tabItems.map(item => ({ label: item, errors: 0})));
    }, [tabItems, setTabButtons]);

    if (columns.length <= 0) {
        return null;
    }

    return <>

        <LayoutTabsRaw
            label={tabs.label}
            tabButtons={tabButtons}
            tabPanels={tabItems.map((item, key) => ({
                    label: item,
                    children: <React.Fragment key={item}>
                        {columns[key] && <Grid container spacing={4}>
                            <FormLayoutFormInfoProvider onDispatch={(action) => {
                                setTimeout(() => dispatch(action), 10);
                            }}>
                                <ErrorCounter onChange={(errorNumber) => { 
                                    setTabButtons(buttons => { 
                                        if ( !buttons[key]) return buttons;
                                        let newButtons = [...buttons];
                                        newButtons[key].errors = errorNumber; 
                                        
                                        return newButtons; 
                                })}} />
                                <Column  elements={elements} configuration={columns[key]} />
                            </FormLayoutFormInfoProvider>
                        </Grid>}
                        {!columns[key] && <Typography>No content for this tab</Typography>}
                    </React.Fragment>,
            }))}
        />
</>
}

function ErrorCounter (props: {onChange: (number: number) => void}) {
    const { childrenFieldPath } = useLayoutFormInfo();
    const {renderedFields} = useFormState();
    const [errors, setErrors] = useState(-1);

    useEffect(() => {
        let newErrors = 0;
        if (renderedFields) {
            for (const path of childrenFieldPath) {
                if (renderedFields[path] && renderedFields[path].error && !renderedFields[path].excluded) {
                    newErrors++;
                }
            }
        }

        if (newErrors === errors) {
            return;
        }

        setErrors(newErrors);
        props.onChange(newErrors);

    }, [renderedFields, childrenFieldPath, props, errors]);


    return <></>
}

type LayoutTabsRawProps = {
    tabButtons: Array<{label: string; errors: number}>;
    tabPanels: Array<{label: string; children: ReactNode}>;
    label: string;
}
export function LayoutTabsRaw(props: LayoutTabsRawProps) {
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