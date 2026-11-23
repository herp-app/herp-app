import * as React from "react";
import { Icon, IconButton, TextField, Tooltip } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui TextField: every state in one grid — default, placeholder,
 * value, helper text, required, error, disabled, changed, locked, small, start / end / icon
 * adornments, hidden label — plus a controlled field that prints its current value. Below, the
 * combinations the string input widget builds (FieldStringDefault): an e-mail or website field with
 * an action button in the start adornment (Tooltip + IconButton as a link), disabled while empty.
 * Last, the multiline field: fixed rows with the corner grip, growing with its text, and growing up
 * to a highest number of lines.
 */

/** The link the action button opens, as FieldStringDefault builds it; none for an empty value. */
function actionHref(format: "email" | "url", value: string): string | undefined {
    if (!value) return undefined;
    if (format === "email") return `mailto:${value}`;
    return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

interface ActionFieldProps {
    format: "email" | "url";
    label: string;
    initialValue: string;
}

/** FieldStringDefault's url / email action: Tooltip + small IconButton link in the start adornment. */
function ActionFieldTile({ format, label, initialValue }: ActionFieldProps) {
    const [value, setValue] = React.useState(initialValue);
    const href = actionHref(format, value);
    return (
        <Tile name={`${format === "email" ? "E-mail" : "Website"} action${value ? "" : " · empty, button disabled"}`} note={href ? `Opens ${href}` : "Nothing to open yet"}>
            <TextField
                label={label}
                value={value}
                onValueChange={setValue}
                type={format === "email" ? "email" : "url"}
                startAdornment={
                    <Tooltip title={format === "email" ? "Write e-mail" : "Open website"}>
                        <IconButton
                            size="small"
                            tabIndex={-1}
                            href={href ?? ""}
                            disabled={!href}
                            target={format === "url" ? "_blank" : undefined}
                        >
                            <Icon name={format === "email" ? "mail_outline" : "language"} size="md" />
                        </IconButton>
                    </Tooltip>
                }
            />
        </Tile>
    );
}

function ControlledTile() {
    const [value, setValue] = React.useState("Jane Doe");
    return (
        <Tile name="Controlled" note={`Current value: ${JSON.stringify(value)}`}>
            <TextField label="Name" value={value} onValueChange={setValue} />
        </Tile>
    );
}

export function TextFieldSection() {
    return (
        <>
            <TileGroup title="States">
                <TileGrid>
                    <Tile name="Default">
                        <TextField label="Name" />
                    </Tile>
                    <Tile name="Placeholder">
                        <TextField label="Name" placeholder="Jane Doe" />
                    </Tile>
                    <Tile name="With value">
                        <TextField label="Name" defaultValue="Jane Doe" />
                    </Tile>
                    <Tile name="Helper text">
                        <TextField label="Customer number" defaultValue="104233" helperText="Six digits, printed on every invoice" />
                    </Tile>
                    <Tile name="Required">
                        <TextField label="Email" type="email" required />
                    </Tile>
                    <Tile name="Error with message">
                        <TextField label="Email" type="email" defaultValue="jane@" error helperText="Enter a complete email address" />
                    </Tile>
                    <Tile name="Disabled">
                        <TextField label="Name" defaultValue="Jane Doe" disabled />
                    </Tile>
                    <Tile name="Changed">
                        <TextField label="Name" defaultValue="Jane Doe" changed />
                    </Tile>
                    <Tile name="Locked">
                        <TextField label="Order number" defaultValue="2026-0042" locked />
                    </Tile>
                    <Tile name="Small">
                        <TextField label="Quantity" defaultValue="12" size="small" />
                    </Tile>
                    <Tile name="Start adornment">
                        <TextField label="Price" defaultValue="19.90" inputMode="decimal" startAdornment="€" />
                    </Tile>
                    <Tile name="End adornment">
                        <TextField label="Weight" defaultValue="2.5" inputMode="decimal" endAdornment="kg" />
                    </Tile>
                    <Tile name="Icon adornment">
                        <TextField label="Email" type="email" placeholder="name@example.com" startAdornment={<Icon name="mail_outline" size="md" />} />
                    </Tile>
                    <Tile name="Hidden label">
                        <TextField label="Search" hideLabel type="search" placeholder="Search…" />
                    </Tile>
                    <ControlledTile />
                </TileGrid>
            </TileGroup>
            <TileGroup title="Combinations of the string input widget">
                <TileGrid>
                    <ActionFieldTile format="email" label="E-mail" initialValue="info@example.com" />
                    <ActionFieldTile format="url" label="Website" initialValue="hisprint.de" />
                    <ActionFieldTile format="email" label="E-mail" initialValue="" />
                </TileGrid>
            </TileGroup>
            <TileGroup title="Multiline">
                <TileGrid>
                    <Tile name="Multiline" note="Three rows, grows by dragging its corner">
                        <TextField label="Notes" multiline defaultValue="Call back on Monday" />
                    </Tile>
                    <Tile name="Grows with its text" note="autoResize, from two rows on, no limit">
                        <TextField label="Notes" multiline autoResize rows={2} defaultValue={"Call back on Monday.\nAsk for the new delivery address."} />
                    </Tile>
                    <Tile name="Grows up to six rows" note="autoResize with maxRows, longer text scrolls">
                        <TextField
                            label="Notes"
                            multiline
                            autoResize
                            rows={2}
                            maxRows={6}
                            defaultValue={"Line 1\nLine 2\nLine 3\nLine 4\nLine 5\nLine 6\nLine 7\nLine 8"}
                        />
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
