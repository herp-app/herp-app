import * as React from "react";
import { Avatar, AvatarGroup, Badge, FieldRow, Text, TextField, Tooltip } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";
import styles from "./PresenceProposalSection.module.css";

/**
 * @file Gallery proposal (designer, 2026-11-09, idea A, not agreed with Johannes yet): where a form
 * shows who else is working on a field. The avatars leave the input and sit at the end of the label
 * line (24px); while someone is in the field, the field gets a ring in that person's colour; "changed
 * by" is a dot on the person's avatar with a tooltip. Built only from kit parts (TextField with a
 * hidden label, Text, Avatar, AvatarGroup, Badge, Tooltip, FieldRow); the ring is a gallery class.
 * The first tile shows today's placement inside the input for comparison.
 */

interface Person {
    name: string;
    initial: string;
    /** Accent key of the person's colour; the ring uses the same accent. */
    color: "teal" | "secondary";
}

const JOHANNES: Person = { name: "Johannes", initial: "J", color: "teal" };
const ANNA: Person = { name: "Anna", initial: "A", color: "secondary" };

/** The ring colour of a person: the fill of their accent. */
function ringStyle(person: Person | undefined): React.CSSProperties | undefined {
    return person ? ({ "--presence-color": `var(--herp-color-accent-${person.color}-fill)` } as React.CSSProperties) : undefined;
}

interface PresenceAvatarsProps {
    /** People in the field right now. */
    present?: ReadonlyArray<Person>;
    /** People who changed the field (dot on their avatar). */
    changedBy?: ReadonlyArray<Person>;
}

/** The avatars at the end of the label line: one per person, a dot for a change, a tooltip each. */
function PresenceAvatars({ present = [], changedBy = [] }: PresenceAvatarsProps) {
    const people = [...present, ...changedBy.filter((person) => !present.includes(person))];
    if (people.length === 0) return null;
    return (
        <AvatarGroup max={3} size="small" className={styles.avatars}>
            {people.map((person) => {
                const changed = changedBy.includes(person);
                const here = present.includes(person);
                const title = [here ? `${person.name} is in this field` : undefined, changed ? `${person.name} changed this field` : undefined]
                    .filter(Boolean).join(" · ");
                return (
                    <Tooltip key={person.name} title={title}>
                        <span className={styles.avatarTrigger} tabIndex={0}>
                            <Badge variant="dot" color="primary" invisible={!changed}>
                                <Avatar size="small" color={person.color}>{person.initial}</Avatar>
                            </Badge>
                        </span>
                    </Tooltip>
                );
            })}
        </AvatarGroup>
    );
}

interface ProposalFieldProps {
    label: string;
    value: string;
    present?: ReadonlyArray<Person>;
    changedBy?: ReadonlyArray<Person>;
    suffix?: string;
}

/** Idea A with the label on top: label line (label left, avatars right), the input below it. */
function ProposalField({ label, value, present = [], changedBy = [], suffix }: ProposalFieldProps) {
    const [text, setText] = React.useState(value);
    return (
        <div className={styles.field}>
            <div className={styles.labelLine} aria-hidden="true">
                <Text variant="label" color="muted" component="span">{label}</Text>
                <PresenceAvatars present={present} changedBy={changedBy} />
            </div>
            <div className={present.length > 0 ? styles.ring : undefined} style={ringStyle(present[0])}>
                <TextField label={label} hideLabel value={text} onValueChange={setText} endAdornment={suffix} />
            </div>
        </div>
    );
}

/** Today: the presence avatars inside the input's end adornment, over the end of the value. */
function TodayTile() {
    return (
        <Tile name="Today: avatars inside the field">
            <TextField
                label="Mindestbestellmenge"
                defaultValue="3"
                endAdornment={
                    <AvatarGroup max={3} size="small">
                        <Avatar size="small">J</Avatar>
                    </AvatarGroup>
                }
            />
        </Tile>
    );
}

/** Idea A in a left label row: the avatars end the label cell, the ring frames the input. */
function LeftRowTile() {
    const [text, setText] = React.useState("0");
    return (
        <Tile name="Left label row (edit mode)">
            <FieldRow
                label={<span className={styles.rowLabel}>Gewicht<PresenceAvatars present={[JOHANNES]} /></span>}
                disableDivider
            >
                <div className={styles.ring} style={ringStyle(JOHANNES)}>
                    <TextField label="Gewicht" hideLabel value={text} onValueChange={setText} endAdornment="g" />
                </div>
            </FieldRow>
        </Tile>
    );
}

export function PresenceProposalSection() {
    return (
        <TileGroup title="Proposal (idea A): who is working on a field — avatars on the label line, a ring in the person's colour">
            <TileGrid>
                <TodayTile />
                <Tile name="Nobody else">
                    <ProposalField label="Mindestbestellmenge" value="3" suffix="pc" />
                </Tile>
                <Tile name="Johannes is in the field">
                    <ProposalField label="Mindestbestellmenge" value="3" suffix="pc" present={[JOHANNES]} />
                </Tile>
                <Tile name="Johannes changed it (dot, tooltip)">
                    <ProposalField label="Umsatzsteuerkategorie" value="Steuerfrei" changedBy={[JOHANNES]} />
                </Tile>
                <Tile name="Anna is in it, Johannes changed it">
                    <ProposalField label="Gewicht" value="0" suffix="g" present={[ANNA]} changedBy={[JOHANNES]} />
                </Tile>
                <LeftRowTile />
            </TileGrid>
        </TileGroup>
    );
}
