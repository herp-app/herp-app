import * as React from "react";
import {
    ActivityGroup,
    ActivityItem,
    Avatar,
    Breadcrumbs,
    Button,
    Chip,
    FactCell,
    FactStrip,
    FieldRow,
    FieldRowList,
    Icon,
    IconButton,
    Link,
    PageHeader,
    SectionCard,
    SidebarRail,
    Stack,
    StatusChip,
    Switch,
    Text,
    TextField,
    Tooltip,
} from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";
import styles from "./DetailPageSection.module.css";

/**
 * @file Gallery section of the detail page parts (SectionCard, FieldRow in a FieldRowList, FactStrip / FactCell,
 * SidebarRail) put together as the variant page of the board "PROPOSED · Variant detail": header,
 * key-facts strip, three columns of section cards with label | value rows, and the SidebarRail with
 * two sections (Activity, a sample Documents with an action in its header; only one open at a time), its collapsed strip and the
 * created / updated footer. A switch flips the page into edit mode with the same layout
 * (Improvement 15): the values become inputs, locked facts keep their lock, a changed input shows its
 * warning border. Values are the real record. A second group shows the SectionCard on its own: the
 * three yml variants, folding, the yml's toggle options (custom icons, a title that folds), disabled
 * folding and a
 * full-width card whose label column stops at its cap.
 */

interface Fact {
    label: string;
    value: string;
    locked?: boolean;
}

const FACTS: ReadonlyArray<Fact> = [
    { label: "SKU", value: "1000000001", locked: true },
    { label: "AvERP SKU", value: "700-00001", locked: true },
    { label: "Customer SKU", value: "CS-100200" },
    { label: "Min. order qty", value: "1 piece" },
    { label: "Tax class", value: "Regelsatz" },
    { label: "Weight", value: "0 g" },
    { label: "Tenant", value: "HIS Print & Service" },
];

type FieldKind = "link" | "text" | "empty" | "action";

interface Field {
    label: string;
    value?: string;
    kind: FieldKind;
    action?: string;
    actionIcon?: string;
    required?: boolean;
}

interface Section {
    title: string;
    icon: string;
    fields: ReadonlyArray<Field>;
}

const COLUMNS: ReadonlyArray<ReadonlyArray<Section>> = [
    [
        { title: "Product & variation", icon: "category", fields: [
            { label: "Product", value: "Aufkleber bedruckt + laminiert", kind: "link", required: true },
            { label: "Material", value: "IP 5701, weiß gl. 122 cm, 1 Rolle (50 mtr)", kind: "link", required: true },
            { label: "Laminat", value: "IP 2810-101 Laminat transparent 122cm 50meter", kind: "link" },
            { label: "Specifications", kind: "empty" },
            { label: "Unit", kind: "empty" },
        ] },
        { title: "Text & information", icon: "notes", fields: [
            { label: "Description intern", kind: "empty" },
            { label: "Manufacturing text", kind: "empty" },
            { label: "Internal info", kind: "empty" },
        ] },
    ],
    [
        { title: "Pricing", icon: "sell", fields: [
            { label: "Price table", value: "No price breaks yet · Manual", kind: "action", action: "Calculate", actionIcon: "calculate" },
            { label: "Calculation", value: "None attached", kind: "action", action: "Add", actionIcon: "add" },
            { label: "Price calculation", kind: "empty" },
            { label: "Packaging unit", kind: "empty" },
        ] },
    ],
    [
        { title: "Customers & usage", icon: "groups", fields: [
            { label: "Used in", value: "1 order position", kind: "link" },
            { label: "Customers", kind: "empty" },
        ] },
        { title: "Drawing & compliance", icon: "architecture", fields: [
            { label: "IMDS number", kind: "empty" },
            { label: "Drawing number", kind: "empty" },
            { label: "Drawing revision", kind: "empty" },
        ] },
    ],
];

function ReadValue({ field }: { field: Field }) {
    switch (field.kind) {
        case "link":
            return <Link href="#detail" underline="hover">{field.value}</Link>;
        case "action":
            return (
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                    <Text color="muted" component="span">{field.value}</Text>
                    <Button size="small" startIcon={field.actionIcon ? <Icon name={field.actionIcon} size="sm" /> : undefined}>{field.action}</Button>
                </Stack>
            );
        case "empty":
            return <Text color="muted" component="span">Not set</Text>;
        default:
            return <>{field.value}</>;
    }
}

function SectionCardSample({ section, editing, showEmpty }: { section: Section; editing: boolean; showEmpty: boolean }) {
    const empties = section.fields.filter((field) => field.kind === "empty").length;
    const visible = editing || showEmpty ? section.fields : section.fields.filter((field) => field.kind !== "empty");
    const allEmpty = visible.length === 0;
    // Generated ids: the side-by-side view renders every section twice.
    const idPrefix = React.useId();
    return (
        <SectionCard
            icon={section.icon}
            title={section.title}
            meta={!editing && !showEmpty && empties > 0 && !allEmpty ? `+${empties} empty` : undefined}
            collapsible
            collapseLabel={`Collapse ${section.title}`}
            expandLabel={`Expand ${section.title}`}
        >
            <FieldRowList>
            {visible.map((field) => {
                const id = `${idPrefix}${field.label.replace(/\W+/g, "-")}`;
                return (
                    <FieldRow
                        key={field.label}
                        label={field.label}
                        required={editing && field.required}
                        htmlFor={editing && field.kind !== "action" ? id : undefined}
                    >
                        {editing && field.kind !== "action"
                            ? <TextField id={id} size="small" hideLabel label={field.label} defaultValue={field.value ?? ""} placeholder="Not set" />
                            : <ReadValue field={field} />}
                    </FieldRow>
                );
            })}
            {allEmpty && (
                <FieldRow label={`All ${empties} fields empty`} labelPlacement="left">
                    <Stack direction="row" justifyContent="flex-end"><Button size="small">Add</Button></Stack>
                </FieldRow>
            )}
            </FieldRowList>
        </SectionCard>
    );
}

function RailSample() {
    const [collapsed, setCollapsed] = React.useState(false);
    const [filter, setFilter] = React.useState("all");
    const filters = [["all", "All"], ["comments", "Comments"], ["changes", "Changes"], ["usage", "Usage"]];
    const activity = (
        <>
            <Stack spacing={1} className={styles.comment}>
                <TextField label="Add a comment" multiline rows={3} placeholder="Write a note for the team. Type @ to mention someone." />
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Text variant="caption" color="muted" component="span">Markdown supported</Text>
                    <Button variant="contained" size="small">Comment</Button>
                </Stack>
            </Stack>
            <Stack direction="row" spacing={0.5} flexWrap="wrap" className={styles.filters}>
                {filters.map(([id, label]) => (
                    <Chip key={id} label={label} variant="outlined" selected={filter === id} onClick={() => setFilter(id)} />
                ))}
                {/* The reading order belongs to the activity content, not to the section header. */}
                <Tooltip title="Newest first"><IconButton size="small" className={styles.sortButton}><Icon name="swap_vert" size="sm" /></IconButton></Tooltip>
            </Stack>
            <ActivityGroup label="October 2026">
                <ActivityItem icon="sync" meta="19.10.2026, 12:54 · integrator.herp.app">Updated by the AvERP sync</ActivityItem>
            </ActivityGroup>
            <ActivityGroup label="September 2026">
                <ActivityItem icon="shopping_cart" meta="21.09.2026, 10:35">Order position: 6 pieces <Link href="#detail" underline="hover">Order 263943364</Link></ActivityItem>
                <ActivityItem icon="add" meta="21.09.2026, 00:00 · [User name]">Variant created</ActivityItem>
            </ActivityGroup>
        </>
    );
    return (
        <div className={collapsed ? styles.railCollapsed : styles.rail}>
            <SidebarRail
                collapsed={collapsed}
                onCollapse={setCollapsed}
                collapseLabel="Hide sidebar"
                expandLabel="Show sidebar"
                sections={[
                    {
                        id: "activity",
                        title: "Activity",
                        icon: "history",
                        count: 3,
                        countLabel: "3 events",
                        children: activity,
                    },
                    {
                        // A sample second section: only one section is open at a time.
                        id: "documents",
                        title: "Documents",
                        icon: "attach_file",
                        count: 2,
                        // One small action in the header, before the chevron (e.g. a menu for the section).
                        action: (
                            <Tooltip title="Actions">
                                <IconButton size="small" aria-label="Actions"><Icon name="more_vert" size="md" /></IconButton>
                            </Tooltip>
                        ),
                        children: (
                            <ActivityGroup label="Files">
                                <ActivityItem icon="picture_as_pdf" meta="12.10.2026 · 2.4 MB">Artwork_v3.pdf</ActivityItem>
                                <ActivityItem icon="image" meta="21.09.2026 · 640 KB">Preview.png</ActivityItem>
                            </ActivityGroup>
                        ),
                    },
                ]}
                footer={
                    <>
                        <span>Updated 19.10.2026, 12:54 · integrator.herp.app</span>
                        <span>Created 21.09.2026, 00:00 · [User name]</span>
                    </>
                }
            />
        </div>
    );
}

function SectionCardStates() {
    const rows = (
        <FieldRowList>
            <FieldRow label="Width">57 mm</FieldRow>
            <FieldRow label="Height">52 mm</FieldRow>
        </FieldRowList>
    );
    return (
        <TileGroup title="SectionCard: variants and folding">
            <TileGrid>
                <Tile name="card (default), with icon and meta">
                    <SectionCard icon="architecture" title="Architecture" meta="+2 empty">{rows}</SectionCard>
                </Tile>
                <Tile name="bordered, with description">
                    <SectionCard variant="bordered" title="Architecture" description="Measures of the printed label">{rows}</SectionCard>
                </Tile>
                <Tile name="section (no frame)">
                    <SectionCard variant="section" title="Architecture">{rows}</SectionCard>
                </Tile>
                <Tile name="Collapsible, starts closed">
                    <SectionCard title="Architecture" collapsible defaultOpen={false} collapseLabel="Collapse" expandLabel="Expand">{rows}</SectionCard>
                </Tile>
                <Tile name="Custom toggle icons (swapped)">
                    <SectionCard title="Architecture" collapsible expandedIcon="remove" collapsedIcon="add" collapseLabel="Collapse" expandLabel="Expand">{rows}</SectionCard>
                </Tile>
                <Tile name="One custom icon (turns while open)">
                    <SectionCard title="Architecture" collapsible expandedIcon="arrow_drop_down" collapseLabel="Collapse" expandLabel="Expand">{rows}</SectionCard>
                </Tile>
                <Tile name="Toggle hidden, the title folds">
                    <SectionCard title="Architecture" collapsible hideToggle>{rows}</SectionCard>
                </Tile>
                <Tile name="Folding disabled (nothing to fold right now)">
                    <SectionCard title="Architecture" meta="+2 empty" collapsible collapseDisabled collapseLabel="Collapse" expandLabel="Expand" />
                </Tile>
            </TileGrid>
            <Tile name="A full-width card (ultra-wide screen): the label column stops at 240px, the value stays close to its label">
                <SectionCard icon="list" title="Totals" className={styles.fullWidth}>
                    <FieldRowList>
                        <FieldRow label="Net total">0 €</FieldRow>
                        <FieldRow label="Tax per rate">19 % · 0 €</FieldRow>
                        <FieldRow label="Gross total">0 €</FieldRow>
                    </FieldRowList>
                </SectionCard>
            </Tile>
        </TileGroup>
    );
}

const CUSTOMER_COLUMNS: ReadonlyArray<ReadonlyArray<Section>> = [
    [
        { title: "General & contact", icon: "contact_page", fields: [
            { label: "Phone", value: "+49 89 123456-0", kind: "text" },
            { label: "E-mail", value: "purchasing@nordlicht.example", kind: "link" },
            { label: "Website", kind: "empty" },
        ] },
    ],
    [
        { title: "Addresses", icon: "location_on", fields: [
            { label: "Default shipping address", value: "Nordlicht Mobility, Musterstr. 12, 12345 Musterstadt", kind: "link" },
            { label: "Default billing address", value: "Nordlicht Mobility, Postfach 1000, 12345 Musterstadt", kind: "link" },
            { label: "Addresses", value: "2 addresses", kind: "text" },
        ] },
    ],
    [
        { title: "Article infos", icon: "inventory_2", fields: [
            { label: "Customer article infos", kind: "empty" },
        ] },
    ],
];

const CUSTOMER_FACTS: ReadonlyArray<Fact> = [
    { label: "Customer number", value: "00042" },
    { label: "AvERP number", value: "100042" },
    { label: "Tax scheme", value: "EU business (reverse charge)" },
    { label: "VAT id", value: "ATU12345678" },
];

/** A record as a timeline entry: number and status (or title) on one line, chips, a few facts. */
function CompactEntry({ number, status, statusColor, title, chips, facts }: {
    number: string;
    status?: string;
    statusColor?: string;
    title?: string;
    chips?: ReadonlyArray<string>;
    facts: ReadonlyArray<[string, React.ReactNode]>;
}) {
    return (
        <Stack spacing={0.5} className={styles.entry}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                <Text variant="bodyStrong" component="span">{number}</Text>
                {status && <StatusChip label={status} color={statusColor} />}
                {title && <Text component="span">{title}</Text>}
            </Stack>
            {chips && (
                <Stack direction="row" spacing={0.5} flexWrap="wrap">
                    {chips.map((chip) => <Chip key={chip} label={chip} variant="outlined" size="small" />)}
                </Stack>
            )}
            <FieldRowList>
                {facts.map(([label, value]) => (
                    <FieldRow key={label} label={label}>{value}</FieldRow>
                ))}
            </FieldRowList>
        </Stack>
    );
}

function CustomerRailSample() {
    const [collapsed, setCollapsed] = React.useState(false);
    return (
        <div className={collapsed ? styles.railCollapsed : styles.rail}>
            <SidebarRail
                collapsed={collapsed}
                onCollapse={setCollapsed}
                collapseLabel="Hide sidebar"
                expandLabel="Show sidebar"
                sections={[
                    {
                        id: "activity",
                        title: "Activity",
                        icon: "history",
                        count: 3,
                        countLabel: "3 events",
                        children: (
                            <>
                        <ActivityGroup label="November 2026">
                            <ActivityItem icon="insert_drive_file" meta="12.11.2026, 14:02 · Max Muster">
                                <Text variant="bodyStrong" component="span">Inquiry</Text>
                                <CompactEntry
                                    number="A-26-0412"
                                    title="Labels for charging cables"
                                    chips={["Urgent", "Sample"]}
                                    facts={[["Responsible", <Stack key="user" direction="row" spacing={0.5} alignItems="center"><Avatar size="small">MM</Avatar><span>Max Muster</span></Stack>]]}
                                />
                            </ActivityItem>
                        </ActivityGroup>
                        <ActivityGroup label="August 2023">
                            <ActivityItem icon="shopping_cart" meta="16.08.2023 · inquiry.herp.app">
                                <Text variant="bodyStrong" component="span">Order</Text>
                                <CompactEntry
                                    number="24078362"
                                    status="Done"
                                    statusColor="grey"
                                    facts={[["Customer order no.", "4500123987"], ["Shipping date", "16.08.2023"]]}
                                />
                            </ActivityItem>
                            <ActivityItem icon="shopping_cart" meta="02.08.2023 · inquiry.herp.app">
                                <Text variant="bodyStrong" component="span">Order</Text>
                                <CompactEntry number="24078301" status="On hold" statusColor="red" facts={[["Customer order no.", "4500123911"]]} />
                            </ActivityItem>
                        </ActivityGroup>
                            </>
                        ),
                    },
                ]}
                footer={
                    <>
                        <span>Updated 12.11.2026, 14:30 · Max Muster</span>
                        <span>Created 03.05.2024, 09:12 · integrator.herp.app</span>
                    </>
                }
            />
        </div>
    );
}

function CustomerPageSample() {
    return (
        <TileGroup title="The customer page, built from the kit (same parts as the variant page)">
            <div className={styles.page}>
                <div className={styles.main}>
                    <PageHeader
                        breadcrumb={<Breadcrumbs aria-label="Breadcrumb"><Link href="#detail" color="muted" underline="hover">General</Link><Link href="#detail" color="muted" underline="hover">Customers</Link><span>Nordlicht Mobility</span></Breadcrumbs>}
                        media={<Avatar size="large" variant="rounded"><Icon name="business" size="md" /></Avatar>}
                        title="Nordlicht Mobility"
                        meta={<StatusChip label="Company" color="indigo" />}
                        actions={<Button variant="contained" startIcon={<Icon name="edit" size="md" />}>Edit</Button>}
                    />
                    <FactStrip>
                        {CUSTOMER_FACTS.map((fact) => <FactCell key={fact.label} label={fact.label} value={fact.value} />)}
                        <FactCell
                            label="Customer manager"
                            value={<Stack direction="row" spacing={0.5} alignItems="center"><Avatar size="small" color="teal">EB</Avatar><span>Erika Beispiel</span></Stack>}
                        />
                    </FactStrip>
                    <div className={styles.columns}>
                        {CUSTOMER_COLUMNS.map((sections, index) => (
                            <Stack key={index} spacing={2}>
                                {sections.map((section) => <SectionCardSample key={section.title} section={section} editing={false} showEmpty={false} />)}
                            </Stack>
                        ))}
                    </div>
                    <div className={styles.related}>
                        <SectionCard icon="request_quote" title="Latest inquiries" collapsible collapseLabel="Collapse Latest inquiries" expandLabel="Expand Latest inquiries">
                            <FieldRowList>
                                <FieldRow label={<Link href="#detail" underline="hover">A-26-0412</Link>}>Labels for charging cables</FieldRow>
                                <FieldRow label={<Link href="#detail" underline="hover">A-26-0388</Link>}>Door signs, 3 sizes</FieldRow>
                            </FieldRowList>
                        </SectionCard>
                        <SectionCard icon="receipt_long" title="Latest orders" collapsible collapseLabel="Collapse Latest orders" expandLabel="Expand Latest orders">
                            <FieldRowList>
                                <FieldRow label={<Link href="#detail" underline="hover">24078362</Link>}><StatusChip label="Done" color="grey" /></FieldRow>
                                <FieldRow label={<Link href="#detail" underline="hover">24078301</Link>}><StatusChip label="On hold" color="red" /></FieldRow>
                            </FieldRowList>
                        </SectionCard>
                    </div>
                </div>
                <CustomerRailSample />
            </div>
        </TileGroup>
    );
}

export function DetailPageSection() {
    const [editing, setEditing] = React.useState(false);
    const [showEmpty, setShowEmpty] = React.useState(false);

    return (
        <>
        <SectionCardStates />
        <TileGroup title="The variant page, built from the kit (switch to edit mode)">
            <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
                <Switch checked={editing} onCheckedChange={setEditing} label="Edit mode" />
                <Switch checked={showEmpty} onCheckedChange={setShowEmpty} label="Show empty fields" disabled={editing} />
            </Stack>
            <div className={styles.page}>
                <div className={styles.main}>
                    <PageHeader
                        breadcrumb={<Breadcrumbs aria-label="Breadcrumb"><Link href="#detail" color="muted" underline="hover">Masterdata</Link><span>Variants</span></Breadcrumbs>}
                        media={<Avatar size="large" variant="rounded"><Icon name="image" size="md" /></Avatar>}
                        title={editing ? "Edit · 1000000001" : "Beschriftung Ethernet Kabel, 57+Lam., 52 Stk."}
                        meta={
                            <>
                                <StatusChip label="Active" color="success" />
                                <Chip label="Sale" variant="outlined" />
                                <Text variant="caption" color="muted" component="span">Variant of <Link href="#detail" underline="hover">Aufkleber bedruckt + laminiert</Link> (10-P00001)</Text>
                            </>
                        }
                        actions={editing
                            ? (
                                <>
                                    <Text variant="caption" color="warning" component="span">1 unsaved change</Text>
                                    <Button onClick={() => setEditing(false)}>Cancel</Button>
                                    <Button variant="outlined" startIcon={<Icon name="save" size="md" />}>Save</Button>
                                    <Button variant="contained" startIcon={<Icon name="check" size="md" />} onClick={() => setEditing(false)}>Save &amp; back</Button>
                                </>
                            )
                            : (
                                <>
                                    <Button startIcon={<Icon name="calculate" size="md" />}>Calculate price table</Button>
                                    <Button variant="contained" startIcon={<Icon name="edit" size="md" />} onClick={() => setEditing(true)}>Edit</Button>
                                </>
                            )}
                    />
                    <FactStrip>
                        {FACTS.map((fact) => (
                            <FactCell
                                key={fact.label}
                                label={fact.label}
                                locked={editing && fact.locked}
                                lockedLabel="Locked"
                                value={editing && !fact.locked
                                    ? <TextField size="small" hideLabel label={fact.label} defaultValue={fact.value} changed={fact.label === "Customer SKU"} />
                                    : fact.value}
                            />
                        ))}
                    </FactStrip>
                    <div className={styles.columns}>
                        {COLUMNS.map((sections, index) => (
                            <Stack key={index} spacing={2}>
                                {sections.map((section) => <SectionCardSample key={section.title} section={section} editing={editing} showEmpty={showEmpty} />)}
                                {editing && index === 2 && (
                                    <SectionCard icon="info" title="Record">
                                        <FieldRowList>
                                            <FieldRow label="Protected from sync">
                                                <Switch label="No" aria-label="Protected from sync" />
                                            </FieldRow>
                                            <FieldRow label="Updated">19.10.2026, 12:54</FieldRow>
                                        </FieldRowList>
                                    </SectionCard>
                                )}
                            </Stack>
                        ))}
                    </div>
                </div>
                <RailSample />
            </div>
        </TileGroup>
        <CustomerPageSample />
        </>
    );
}
