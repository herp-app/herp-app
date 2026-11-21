import type { ReactNode } from 'react';
import { Stack, Tab, Tabs } from '@mui/material';
import React, { useCallback, useState } from 'react';
import { useT } from "../../translation/Translation";
import Icon from '../../../ui/Icon';

/**
 * @file The plain tabs of a layout, without any layout logic. A tab is chosen by its id.
 * `defaultTab` names the tab that opens first. Without it, or when its tab is not there, the first
 * tab opens. The same fallback applies when the open tab goes away. A tab can show an icon
 * ligature in front of its label. By default all panels stay mounted and the closed ones are only
 * hidden, so fields in a closed tab still count for the form (error badges, for example). With
 * `onlyActivePanel` only the open panel is mounted, so a hidden panel does not keep working
 * (polling, for example) in the background. Two tabs with the same id both still open.
 * The props hold no MUI types, so another tabs component can replace the inside later.
 */

export type LayoutTabsRawTab = {
    id: string;
    label: string;
    /** Icon name (an icon ligature) shown in front of the label. */
    icon?: string;
    children: ReactNode;
};

type LayoutTabsRawProps = {
    tabs: Array<LayoutTabsRawTab>;
    /** Id of the tab that opens first. */
    defaultTab?: string;
    /** Mount only the open panel. Without it all panels stay mounted and the closed ones are hidden. */
    onlyActivePanel?: boolean;
    label: string;
};

/**
 * A unique key per tab. A tab keeps its id as key. Stored layouts can hold two tabs with the same
 * id, so a later tab with an id that is already taken gets its position added.
 */
function tabKeysOf(tabs: Array<LayoutTabsRawTab>): Array<string> {
    const seen = new Set<string>();
    return tabs.map((tab, index) => {
        const key = seen.has(tab.id) ? `${tab.id}~${index}` : tab.id;
        seen.add(key);
        return key;
    });
}

/** The key of the open tab: the chosen one while it exists, else the default one, else the first. */
function activeTabKey(keys: Array<string>, chosen: string | undefined, defaultTab: string | undefined): string | undefined {
    if (chosen && keys.includes(chosen)) {
        return chosen;
    }
    if (defaultTab && keys.includes(defaultTab)) {
        return defaultTab;
    }
    return keys[0];
}

export function LayoutTabsRaw(props: LayoutTabsRawProps) {
    const t = useT();
    const { tabs, defaultTab, onlyActivePanel, label } = props;
    const [chosen, setChosen] = useState<string>();
    const keys = tabKeysOf(tabs);
    const active = activeTabKey(keys, chosen, defaultTab);

    const handleChange = useCallback((_event: React.SyntheticEvent, next: string) => {
        setChosen(next);
    }, []);


    return <>
        <Tabs value={active ?? false} onChange={handleChange} aria-label={label} variant="scrollable" scrollButtons="auto">
            {tabs.map((tab, index) => (
                <Tab
                    key={keys[index]}
                    value={keys[index]}
                    id={`${label}-tab-${keys[index]}`}
                    aria-controls={`${label}-tabpanel-${keys[index]}`}
                    label={tab.icon
                        ? <Stack component="span" direction="row" spacing={1} alignItems="center">
                            <Icon>{tab.icon}</Icon>
                            <span>{t(tab.label)}</span>
                        </Stack>
                        : t(tab.label)}
                />
            ))}
        </Tabs>

        {/* Keyed by the tab, so two tabs with the same kind of content never share state. */}
        {tabs.map((tab, index) => {
            const key = keys[index];
            const open = key === active;
            if (!open && onlyActivePanel) {
                return null;
            }
            return <div key={key} role="tabpanel" hidden={!open} id={`${label}-tabpanel-${key}`} aria-labelledby={`${label}-tab-${key}`}>
                {tab.children}
            </div>;
        })}
    </>;
}
