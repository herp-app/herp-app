import type { IDataInputScope, IField, IFieldExpressions, ISchema } from "herp-types";
import type { ExpressionType } from "herp-expressions";
import { Box, Tab, Tabs, Typography } from "@mui/material";
import { useMemo, useState } from "react";
import DataObjectIcon from '@mui/icons-material/DataObject';
import SettingsIcon from '@mui/icons-material/Settings';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import PillContextDataSelect from "./PillContextDataSelect";
import PillDateSelect from "./PillDateSelect";
import PillUtilsSelect from "./PillUtilsSelect";

enum TabValues {
    data = 0,
    dates = 1,
    utils = 2,
}

/** Expression types that map to the "data" tab (context-based TreeView) */
const DATA_TAB_TYPES: ExpressionType[] = ['context'];

/** Expression types that map to the "dates" tab */
const DATES_TAB_TYPES: ExpressionType[] = ['date'];

/** Expression types that map to the "utils" tab */
const UTILS_TAB_TYPES: ExpressionType[] = ['index', 'parentIndex', 'generate', 'config', 'user', 'link', 'menuLink', 'translation'];

export type PillSelectorProps = {
    acceptData: ISchema | IField;
    expressions?: IFieldExpressions;
    query?: string;
    scope?: IDataInputScope;
}

export default function PillSelector(props: PillSelectorProps) {
    const { expressions, query, scope } = props;
    const fieldAllowed = expressions?.allowed;
    const scopeAllowed = scope?.pillTypes;
    // Field-level and scope-level allowlists AND together. Undefined on either
    // side means "no restriction from this layer".
    const allowed = useMemo<ExpressionType[] | undefined>(() => {
        if (!fieldAllowed && !scopeAllowed) return undefined;
        if (fieldAllowed && scopeAllowed) {
            return fieldAllowed.filter(t => scopeAllowed.includes(t));
        }
        return fieldAllowed ?? scopeAllowed;
    }, [fieldAllowed, scopeAllowed]);
    const hasQuery = query !== undefined && query.length > 0;

    const showDataTab = useMemo(() => !allowed || DATA_TAB_TYPES.some(t => allowed.includes(t)), [allowed]);
    const showDatesTab = useMemo(() => !allowed || DATES_TAB_TYPES.some(t => allowed.includes(t)), [allowed]);
    const showUtilsTab = useMemo(() => !allowed || UTILS_TAB_TYPES.some(t => allowed.includes(t)), [allowed]);

    const defaultTab = showDataTab ? TabValues.data : showDatesTab ? TabValues.dates : TabValues.utils;
    const [activeTab, setActiveTab] = useState<TabValues>(defaultTab);
    const handleChange = (event: React.SyntheticEvent, newValue: TabValues) => {
        setActiveTab(newValue);
    };

    // When query is active, show all sections as a flat filtered list (no tabs)
    if (hasQuery) {
        return <Box>
            {query && <Typography variant="caption" color="text.secondary" sx={{ px: 1, pt: 0.5, display: 'block' }}>
                /{query}
            </Typography>}
            {showDataTab && <PillContextDataSelect {...props} />}
            {showDatesTab && <PillDateSelect {...props} />}
            {showUtilsTab && <PillUtilsSelect {...props} />}
        </Box>
    }

    return <Box>

    <Tabs value={activeTab} onChange={handleChange} aria-label={"Form edit"}>
        {showDataTab && <Tab
            icon={<DataObjectIcon />}
            value={TabValues.data}
        />}
        {showDatesTab && <Tab
            icon={<CalendarMonthIcon />}
            value={TabValues.dates}
        />}
        {showUtilsTab && <Tab
            icon={<SettingsIcon />}
            value={TabValues.utils}
        />}
    </Tabs>

    {showDataTab && <TabPanel index={TabValues.data} value={activeTab}>
        <PillContextDataSelect {...props} />
    </TabPanel>}
    {showDatesTab && <TabPanel index={TabValues.dates} value={activeTab}>
        <PillDateSelect {...props} />
    </TabPanel>}
    {showUtilsTab && <TabPanel index={TabValues.utils} value={activeTab}>
        <PillUtilsSelect {...props} />
    </TabPanel>}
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
