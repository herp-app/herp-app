import * as React from "react";
import { Icon, Tab, TabContext, TabList, TabPanel, Tabs, Text, type TabValue } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Tabs: the bar alone (MUI core, the active value as note), bar
 * and linked panels (MUI lab), a disabled tab, icons before and above the label, icon-only tabs (as
 * in the pill selector), full width, a long scrolling bar and the vertical bar.
 */

function Controlled(props: { children: (value: TabValue, setValue: (value: TabValue) => void) => React.ReactNode; initial: TabValue }) {
    const [value, setValue] = React.useState<TabValue>(props.initial);
    return <>{props.children(value, setValue)}</>;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function TabsSection() {
    return (
        <>
            <TileGroup title="Bar alone and with panels">
                <TileGrid>
                    <Controlled initial="layout">
                        {(value, setValue) => (
                            <Tile name="Tabs + Tab" note={`value: ${value}`}>
                                <Tabs value={value} onChange={(_event, next) => setValue(next)} aria-label="Designer">
                                    <Tab value="fields" label="Fields" />
                                    <Tab value="layout" label="Layout" />
                                    <Tab value="elements" label="Elements" />
                                </Tabs>
                            </Tile>
                        )}
                    </Controlled>
                    <Controlled initial={0}>
                        {(value, setValue) => (
                            <Tile name="TabContext + TabPanel">
                                <TabContext value={value} onChange={(_event, next) => setValue(next)}>
                                    <TabList aria-label="Customer">
                                        <Tab value={0} label="Details" />
                                        <Tab value={1} label="Orders" />
                                        <Tab value={2} label="Archive" disabled />
                                    </TabList>
                                    <TabPanel value={0}><Text>Name, address and contact persons.</Text></TabPanel>
                                    <TabPanel value={1}><Text>12 orders this year.</Text></TabPanel>
                                    <TabPanel value={2}><Text>Archived records.</Text></TabPanel>
                                </TabContext>
                            </Tile>
                        )}
                    </Controlled>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Icons">
                <TileGrid>
                    <Controlled initial="mail">
                        {(value, setValue) => (
                            <Tile name="icon start">
                                <Tabs value={value} onChange={(_event, next) => setValue(next)} aria-label="Channels">
                                    <Tab value="mail" label="E-mail" icon={<Icon name="mail_outline" size="md" />} />
                                    <Tab value="phone" label="Phone" icon={<Icon name="phone" size="md" />} />
                                </Tabs>
                            </Tile>
                        )}
                    </Controlled>
                    <Controlled initial="mail">
                        {(value, setValue) => (
                            <Tile name="icon top">
                                <Tabs value={value} onChange={(_event, next) => setValue(next)} aria-label="Channels">
                                    <Tab value="mail" label="E-mail" icon={<Icon name="mail_outline" size="md" />} iconPosition="top" />
                                    <Tab value="phone" label="Phone" icon={<Icon name="phone" size="md" />} iconPosition="top" />
                                </Tabs>
                            </Tile>
                        )}
                    </Controlled>
                    <Controlled initial="data">
                        {(value, setValue) => (
                            <Tile name="icon only (pill selector)">
                                <Tabs value={value} onChange={(_event, next) => setValue(next)} aria-label="Insert">
                                    <Tab value="data" aria-label="Data" title="Data" icon={<Icon name="data_object" size="md" />} />
                                    <Tab value="dates" aria-label="Dates" title="Dates" icon={<Icon name="calendar_month" size="md" />} />
                                    <Tab value="utils" aria-label="Utilities" title="Utilities" icon={<Icon name="settings" size="md" />} />
                                </Tabs>
                            </Tile>
                        )}
                    </Controlled>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Width and orientation">
                <TileGrid>
                    <Controlled initial="new">
                        {(value, setValue) => (
                            <Tile name="fullWidth">
                                <div style={{ width: "100%" }}>
                                    <Tabs value={value} onChange={(_event, next) => setValue(next)} variant="fullWidth" aria-label="Reference">
                                        <Tab value="new" label="New" />
                                        <Tab value="existing" label="Existing" />
                                    </Tabs>
                                </div>
                            </Tile>
                        )}
                    </Controlled>
                    <Controlled initial="March">
                        {(value, setValue) => (
                            <Tile name="scrollable">
                                <div style={{ width: "100%", minWidth: 0 }}>
                                    <Tabs value={value} onChange={(_event, next) => setValue(next)} variant="scrollable" aria-label="Month">
                                        {MONTHS.map((month) => <Tab key={month} value={month} label={month} />)}
                                    </Tabs>
                                </div>
                            </Tile>
                        )}
                    </Controlled>
                    <Controlled initial="general">
                        {(value, setValue) => (
                            <Tile name="vertical">
                                <TabContext value={value} onChange={(_event, next) => setValue(next)} orientation="vertical">
                                    <TabList aria-label="Settings">
                                        <Tab value="general" label="General" />
                                        <Tab value="users" label="Users" />
                                        <Tab value="apps" label="Apps" />
                                    </TabList>
                                    <TabPanel value="general"><Text>General settings.</Text></TabPanel>
                                    <TabPanel value="users"><Text>Users and roles.</Text></TabPanel>
                                    <TabPanel value="apps"><Text>Installed apps.</Text></TabPanel>
                                </TabContext>
                            </Tile>
                        )}
                    </Controlled>
                </TileGrid>
            </TileGroup>
        </>
    );
}
