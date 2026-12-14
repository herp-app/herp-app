import * as React from "react";
import { Avatar, Icon, Select, type SelectOption } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Select: every state of the shared field frame (placeholder,
 * value, helper, required, error, disabled, changed, locked, small), the optional field's "none"
 * choice, options with icons, several values, options under group headings, and the enumeration
 * field's combination (lifecycle).
 */

const UNITS: ReadonlyArray<SelectOption> = [
    { value: "piece", label: "Piece" },
    { value: "metre", label: "Metre" },
    { value: "sheet", label: "Sheet" },
    { value: "roll", label: "Roll", disabled: true },
];

const LIFECYCLE: ReadonlyArray<SelectOption> = [
    { value: "draft", label: "Draft", icon: <Icon name="edit_note" size="md" /> },
    { value: "active", label: "Active", icon: <Icon name="check_circle" size="md" /> },
    { value: "expiring", label: "Expiring", icon: <Icon name="schedule" size="md" /> },
    { value: "archived", label: "Archived", icon: <Icon name="inventory_2" size="md" /> },
];

const TENANTS: ReadonlyArray<SelectOption> = [
    { value: "his", label: "HIS Print & Service", textLabel: "HIS Print & Service", icon: <Avatar size="small" variant="rounded" color="primary">HP</Avatar> },
    { value: "flamingo", label: "Flamingo Wear", textLabel: "Flamingo Wear", icon: <Avatar size="small" variant="rounded" color="pink">FW</Avatar> },
];

const TARGETS: ReadonlyArray<SelectOption> = [
    { value: "orderForm", label: "Order form", group: "Order management" },
    { value: "offerForm", label: "Offer form", group: "Order management" },
    { value: "customerForm", label: "Customer form", group: "CRM" },
    { value: "contactForm", label: "Contact form", group: "CRM" },
    { value: "looseForm", label: "Loose form", group: "Other" },
];

function EnumerationTile() {
    const [value, setValue] = React.useState<string | null>("active");
    return (
        <Tile name="Enumeration field (optional, with none)" note={`Value: ${JSON.stringify(value)}`}>
            <Select label="Lifecycle" options={LIFECYCLE} value={value} onValueChange={setValue} emptyOption="None" changed={value !== "active"} />
        </Tile>
    );
}

function MultipleTile() {
    const [value, setValue] = React.useState<string[]>(["piece", "sheet"]);
    return (
        <Tile name="multiple" note={`Value: ${JSON.stringify(value)}`}>
            <Select label="Allowed units" multiple options={UNITS} value={value} onValueChange={setValue} placeholder="Choose units" />
        </Tile>
    );
}

export function SelectSection() {
    return (
        <>
            <TileGroup title="States">
                <TileGrid>
                    <Tile name="Placeholder">
                        <Select label="Unit" options={UNITS} placeholder="Choose a unit" />
                    </Tile>
                    <Tile name="With value">
                        <Select label="Unit" options={UNITS} defaultValue="metre" />
                    </Tile>
                    <Tile name="Helper text, required">
                        <Select label="Unit" options={UNITS} required helperText="Used on invoices" placeholder="Choose a unit" />
                    </Tile>
                    <Tile name="Error">
                        <Select label="Unit" options={UNITS} required error helperText="Choose a unit" placeholder="Choose a unit" />
                    </Tile>
                    <Tile name="Disabled">
                        <Select label="Unit" options={UNITS} defaultValue="piece" disabled />
                    </Tile>
                    <Tile name="Changed">
                        <Select label="Unit" options={UNITS} defaultValue="sheet" changed />
                    </Tile>
                    <Tile name="Locked">
                        <Select label="Unit" options={UNITS} defaultValue="piece" locked />
                    </Tile>
                    <Tile name="Small">
                        <Select label="Unit" options={UNITS} defaultValue="piece" size="small" />
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Combinations">
                <TileGrid>
                    <EnumerationTile />
                    <MultipleTile />
                    <Tile name="Options with an avatar (tenant)">
                        <Select label="Tenant" options={TENANTS} defaultValue="his" />
                    </Tile>
                    <Tile name="Options under group headings (bundles)">
                        <Select label="Target" options={TARGETS} placeholder="Pick a target…" />
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
