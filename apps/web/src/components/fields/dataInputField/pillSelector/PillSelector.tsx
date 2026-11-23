import type { IDataInputScope, IField, IFieldExpressions, ISchema } from "herp-types";
import { Text } from "herp-ui";
import type { ExpressionType } from "herp-expressions";
import { Box, Tab, Tabs } from "@mui/material";
import { useMemo, useState } from "react";
import DataObjectIcon from '@mui/icons-material/DataObject';
import SettingsIcon from '@mui/icons-material/Settings';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import PillContextDataSelect from "./PillContextDataSelect";
import PillDateSelect from "./PillDateSelect";
import PillUtilsSelect from "./PillUtilsSelect";
import { useMergedDataContext } from "../../../../app/dataContext/DataContext";
import { useAvailableContracts } from "../../../../app/dataContext/ConfigContext";
import u from "../../../../ui/layout/utils.module.css";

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
    // Use the MERGED context (full chain incl. the root `currentUser`), matching
    // what `PillContextDataSelect` renders. Reading only the innermost instance
    // (`useDataContext`) hid the data tab whenever the relevant context lived in
    // a parent scope — e.g. `currentUser` (published at the root) was
    // unreachable in a markdown editor whose innermost instance had no schema'd
    // data, so the gate collapsed the tab entirely.
    const { data: contextData } = useMergedDataContext();
    const available = useAvailableContracts();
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

    // Whether the data tab has anything to show after the scope's context-key
    // filter and the schema/values emptiness check. On a dashboard with no
    // published context (or one where the scope masks everything out) the
    // tab would otherwise render an empty `{}` placeholder — collapse it
    // and let the dates/utils tabs render as the default instead.
    const hasContextData = useMemo(() => {
        const contextKeys = scope?.contextKeys;
        const excludeKeys = scope?.excludeContextKeys;
        // Mirror PillContextDataSelect's gate: ConfigContext allowlist wins when
        // present, else the legacy `dataInputScope` regex.
        const allowKey = (key: string): boolean => {
            if (key.startsWith('_')) return false;
            if (available) {
                return available.keys.has(key) && !available.exclude.some(re => re.test(key));
            }
            if (contextKeys && contextKeys.length > 0 && !contextKeys.some(re => re.test(key))) return false;
            if (excludeKeys && excludeKeys.some(re => re.test(key))) return false;
            return true;
        };
        for (const [key, entry] of Object.entries(contextData ?? {})) {
            if (!allowKey(key)) continue;
            const schemaKeys = entry?.schema ? Object.keys(entry.schema) : [];
            const valueKeys = entry?.values ? Object.keys(entry.values).filter(k => k !== '_hid') : [];
            if (schemaKeys.length > 0 || valueKeys.length > 0) return true;
        }
        return false;
    }, [contextData, available, scope?.contextKeys, scope?.excludeContextKeys]);

    const showDataTab = useMemo(
        () => (!allowed || DATA_TAB_TYPES.some(t => allowed.includes(t))) && hasContextData,
        [allowed, hasContextData],
    );
    const showDatesTab = useMemo(() => !allowed || DATES_TAB_TYPES.some(t => allowed.includes(t)), [allowed]);
    const showUtilsTab = useMemo(() => !allowed || UTILS_TAB_TYPES.some(t => allowed.includes(t)), [allowed]);

    const defaultTab = showDataTab ? TabValues.data : showDatesTab ? TabValues.dates : TabValues.utils;
    const [activeTab, setActiveTab] = useState<TabValues>(defaultTab);
    const handleChange = (event: React.SyntheticEvent, newValue: TabValues) => {
        setActiveTab(newValue);
    };

    // When query is active, show all sections as a flat filtered list (no tabs)
    if (hasQuery) {
        return <Box sx={{ flex: 1, minHeight: 0, maxHeight: '100%', overflow: 'auto' }}>
            {query && <Text className={`${u.px1} ${u.pt05} ${u.block}`} variant="caption" color="muted">
                /{query}
            </Text>}
            {showDataTab && <PillContextDataSelect {...props} />}
            {showDatesTab && <PillDateSelect {...props} />}
            {showUtilsTab && <PillUtilsSelect {...props} />}
        </Box>
    }

    // Flex column so the tab bar stays fixed and only the panel scrolls; the
    // height is bounded by the popover paper (capped to the viewport), keeping
    // long lists reachable instead of running off the bottom of the screen.
    return <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, maxHeight: '100%' }}>

    <Tabs value={activeTab} onChange={handleChange} aria-label={"Form edit"} sx={{ flexShrink: 0 }}>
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
        // Only the active panel becomes the flex child that fills (and scrolls
        // within) the remaining popover height. Hidden panels keep `hidden`'s
        // display:none so they don't claim flex space.
        style={value === index ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } : undefined}
        {...other}
      >
        {value === index && (
          <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
            {children}
          </Box>
        )}
      </div>
    );
  }
