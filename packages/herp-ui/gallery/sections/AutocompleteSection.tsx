import * as React from "react";
import { Autocomplete, Avatar, Stack, Text } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Autocomplete, shaped like the field widgets that will use it:
 * the reference field (objects from a server search with a short delay, loading, no matches, a
 * two-line option), the user reference (avatar options), the multiple enumeration (roles as chips),
 * and the states of the shared field frame. Values are from the local database.
 */

interface Reference {
    id: string;
    name: string;
    number: string;
}

const MATERIALS: ReadonlyArray<Reference> = [
    { id: "m1", name: "IP 5701, weiß gl. 122 cm, 1 Rolle (50 mtr)", number: "20-M00412" },
    { id: "m2", name: "IP 2810-101 Laminat transparent 122cm 50meter", number: "20-M00388" },
    { id: "m3", name: "Avery 500 Event Film, weiß matt", number: "20-M00127" },
    { id: "m4", name: "Banner PVC 510 g, frontlit", number: "20-M00056" },
    { id: "m5", name: "Bilderdruckpapier 170 g, glänzend", number: "20-M00203" },
];

interface User {
    id: string;
    name: string;
    initials: string;
    color: string;
}

const USERS: ReadonlyArray<User> = [
    { id: "u1", name: "Johannes Hoffmann", initials: "JH", color: "indigo" },
    { id: "u2", name: "Anna Krüger", initials: "AK", color: "secondary" },
    { id: "u3", name: "integrator.herp.app", initials: "IN", color: "grey" },
];

const ROLES: ReadonlyArray<string> = ["Sale", "Purchase", "Production", "Sample", "Spare part"];

/** The reference field's pattern: the caller searches (here: a delayed local filter), the kit only shows. */
function ReferenceTile() {
    const [value, setValue] = React.useState<Reference | null>(MATERIALS[0]);
    const [results, setResults] = React.useState<ReadonlyArray<Reference>>(MATERIALS);
    const [loading, setLoading] = React.useState(false);
    const timer = React.useRef<number | undefined>(undefined);

    const search = (query: string): void => {
        window.clearTimeout(timer.current);
        setLoading(true);
        timer.current = window.setTimeout(() => {
            const needle = query.toLowerCase();
            setResults(MATERIALS.filter((material) => material.name.toLowerCase().includes(needle) || material.number.includes(needle)));
            setLoading(false);
        }, 600);
    };

    return (
        <Tile name="Reference field: server search" note={`Value: ${value ? value.number : "null"}`}>
            <Autocomplete<Reference>
                label="Material"
                required
                options={results}
                value={value}
                onChange={setValue}
                getOptionLabel={(material) => material.name}
                getOptionKey={(material) => material.id}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                filterOptions={false}
                onInputChange={(text, reason) => { if (reason === "input") search(text); }}
                loading={loading}
                loadingText="Searching…"
                noOptionsText="No material found"
                renderOption={(material) => (
                    <Stack spacing={0}>
                        <span>{material.name}</span>
                        <Text variant="caption" color="muted" component="span">{material.number}</Text>
                    </Stack>
                )}
                openLabel="Open list"
                clearLabel="Clear"
            />
        </Tile>
    );
}

function UserTile() {
    const [value, setValue] = React.useState<User | null>(USERS[0]);
    return (
        <Tile name="User reference: avatar options">
            <Autocomplete<User>
                label="Assigned to"
                options={USERS}
                value={value}
                onChange={setValue}
                getOptionLabel={(user) => user.name}
                getOptionKey={(user) => user.id}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                renderOption={(user) => (
                    <Stack direction="row" spacing={1} alignItems="center">
                        <Avatar size="small" color={user.color}>{user.initials}</Avatar>
                        <span>{user.name}</span>
                    </Stack>
                )}
                startAdornment={value ? <Avatar size="small" color={value.color}>{value.initials}</Avatar> : undefined}
                noOptionsText="Nobody found"
                openLabel="Open list"
                clearLabel="Clear"
            />
        </Tile>
    );
}

function RolesTile() {
    const [value, setValue] = React.useState<string[]>(["Sale"]);
    return (
        <Tile name="Multiple enumeration: roles as chips" note={`Value: ${JSON.stringify(value)}`}>
            <Autocomplete<string>
                label="Article roles"
                multiple
                options={ROLES}
                value={value}
                onChange={setValue}
                placeholder="Add a role"
                noOptionsText="No role matches"
                getRemoveLabel={(role) => `Remove ${role}`}
                openLabel="Open list"
                clearLabel="Clear all"
            />
        </Tile>
    );
}

export function AutocompleteSection() {
    return (
        <>
            <TileGroup title="Combinations of the field widgets">
                <TileGrid>
                    <ReferenceTile />
                    <UserTile />
                    <RolesTile />
                </TileGrid>
            </TileGroup>
            <TileGroup title="States">
                <TileGrid>
                    <Tile name="Placeholder">
                        <Autocomplete<string> label="Tax class" options={["Regelsatz", "Ermäßigt", "Steuerfrei"]} placeholder="Search…" openLabel="Open list" clearLabel="Clear" />
                    </Tile>
                    <Tile name="Error">
                        <Autocomplete<string> label="Tax class" options={["Regelsatz", "Ermäßigt"]} required error helperText="Choose a tax class" openLabel="Open list" clearLabel="Clear" />
                    </Tile>
                    <Tile name="Disabled">
                        <Autocomplete<string> label="Tax class" options={["Regelsatz"]} defaultValue="Regelsatz" disabled openLabel="Open list" clearLabel="Clear" />
                    </Tile>
                    <Tile name="Changed">
                        <Autocomplete<string> label="Tax class" options={["Regelsatz", "Ermäßigt"]} defaultValue="Ermäßigt" changed openLabel="Open list" clearLabel="Clear" />
                    </Tile>
                    <Tile name="Locked">
                        <Autocomplete<string> label="Tax class" options={["Regelsatz"]} defaultValue="Regelsatz" locked openLabel="Open list" clearLabel="Clear" />
                    </Tile>
                    <Tile name="Small, not clearable">
                        <Autocomplete<string> label="Tax class" options={["Regelsatz", "Ermäßigt"]} defaultValue="Regelsatz" size="small" disableClearable openLabel="Open list" clearLabel="Clear" />
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
