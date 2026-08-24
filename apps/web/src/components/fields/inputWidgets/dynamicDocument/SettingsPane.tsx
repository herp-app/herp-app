import type { IEntryRow } from './entryModel';
import type { IField, IFormState, ISchema, IValues } from 'herp-types';
import { FormHelperText } from '@mui/material';
import { useCallback, useRef, useState } from 'react';
import { isEqual } from 'lodash';
import { useT } from '../../../translation/Translation';
import Form from '../../../forms/Form';
import { buildSeed, EDITABLE_SETTINGS, entrySessionId } from './entryModel';

interface Props {
    /** The selected row. Its key may change while this pane stays mounted —
     *  the pane follows a rename; the HOST must key the pane by
     *  `entrySessionId(row)` so only selecting another row remounts it. */
    row: IEntryRow;
    /** The manager's OWN schema map (the field's value). */
    schema: ISchema;
    /** Keys defined by the inherited parent schema. */
    inheritedKeys: Set<string>;
    /** The chosen type's settings schema, reduced to the editable keys — the
     *  exact field set the form renders. */
    settingsSchema: ISchema;
    /** The HOST form's configuration — scope/mode of the surface this widget
     *  lives on, forwarded into the embedded form (dataInputScope rule). */
    formConfiguration: IFormState['formConfiguration'] | undefined;
    /** Writes the next schema map; `followKey` moves the selection to the
     *  renamed row so it does not detach from the entry it edits. */
    onCommit: (next: ISchema, followKey?: string) => void;
}

/**
 * Settings form for ONE schema entry. The form owns its editing state; this
 * pane decides when that state must be thrown away (a remount via revision):
 * only when the entry changed OUTSIDE this pane — a collaborator's edit, or a
 * reset to inherited. Our own commits echo back through the outer form and
 * are recognised by deep-comparing against what we last wrote, so typing
 * never re-seeds (`appliedRef`/revision, same machinery as the values widget).
 */
function SettingsPane({ row, schema, inheritedKeys, settingsSchema, formConfiguration, onCommit }: Props) {
    const t = useT();

    /** Editable subset this pane last committed (or last seeded). An incoming
     *  entry equal to this is our own echo; anything else is external. */
    const appliedRef = useRef<IValues>();
    const seedRef = useRef<{ values: IValues; revision: number }>({ values: {} as IValues, revision: 0 });

    const incoming = buildSeed(row.entry);
    if (!appliedRef.current || !isEqual(incoming, appliedRef.current)) {
        seedRef.current = { values: incoming, revision: seedRef.current.revision + 1 };
        appliedRef.current = incoming;
    }

    /** The name the user typed while it still collides with another key. It
     *  lives only in the form until it stops colliding; shown as a hint. */
    const [collision, setCollision] = useState<string | undefined>(undefined);

    const handleChange = useCallback((values: IValues) => {
        const incomingValues = values as Record<string, unknown>;

        // Only the editable settings come back from the form (plus echoes of
        // seeded keys such as `_hid` as an empty string — filtered here so the
        // entry's identity and wiring survive every keystroke).
        const nextEntry: Record<string, unknown> = { ...row.entry };
        for (const key of EDITABLE_SETTINGS) {
            if (key in incomingValues) nextEntry[key] = incomingValues[key];
        }

        // The form emits its FULL field set (emitInvalidValues) but never null
        // or undefined — a rendered settings key MISSING from the payload was
        // cleared, so it must leave the entry instead of silently reverting to
        // the stale stored value. Only keys the form actually renders qualify;
        // `name` is structural (the key derives from it) and never deleted.
        for (const key of Object.keys(settingsSchema)) {
            if (key === 'name') continue;
            if (!(key in incomingValues)) delete nextEntry[key];
        }

        // Refining an inherited entry writes an OWN entry under the inherited
        // key — that shared key is what ties refinement and original together,
        // so it never rotates here (the name field is hidden for refinements).
        if (row.inherited) {
            appliedRef.current = buildSeed(nextEntry as IField);
            setCollision(undefined);
            onCommit({ ...schema, [row.key]: nextEntry as IField });
            return;
        }

        const typedName = typeof nextEntry.name === 'string' && nextEntry.name ? nextEntry.name : row.key;
        // A rename may not land on a key that already exists — own or
        // inherited: it would overwrite the other entry (or silently turn this
        // addition into a refinement). And since the form emits per keystroke,
        // transient prefixes collide too ("size" while "sizes" exists). The
        // entry stays under its current key until the typed name is unique;
        // key and stored name always match.
        const collides = typedName !== row.key && (typedName in schema || inheritedKeys.has(typedName));
        const nextKey = collides ? row.key : typedName;
        nextEntry.name = nextKey;
        setCollision(collides ? typedName : undefined);

        appliedRef.current = buildSeed(nextEntry as IField);

        if (nextKey === row.key) {
            onCommit({ ...schema, [row.key]: nextEntry as IField });
            return;
        }

        // Rename: re-key in place so the entry keeps its position.
        const next: ISchema = {};
        for (const [key, entry] of Object.entries(schema)) {
            if (key === row.key) next[nextKey] = nextEntry as IField;
            else next[key] = entry;
        }
        onCommit(next, nextKey);
    }, [row, schema, inheritedKeys, settingsSchema, onCommit]);

    // A collision can dissolve from outside (the other entry gets removed or
    // renamed) — the hint only shows while it still holds.
    const activeCollision = collision && collision !== row.key
        && (collision in schema || inheritedKeys.has(collision))
        ? collision
        : undefined;

    // Same identity the host keys this pane by — stable across a rename, so
    // the form's atoms stay bound while the row key follows the typed name.
    const sessionId = entrySessionId(row);

    return (
        <>
            <Form
                key={`settings#${seedRef.current.revision}`}
                name={`dynamicSchemaEntry_${sessionId}`}
                hid={`Field__dynamicDocumentSchema.entry.${sessionId}`}
                schema={settingsSchema}
                values={seedRef.current.values}
                onChange={handleChange}
                publishContext={false}
                showSaveButton={false}
                configuration={{ emitInvalidValues: true }}
                allowDataInput={formConfiguration?.allowDataInput}
                dataInputScope={formConfiguration?.dataInputScope}
            />
            {activeCollision && (
                <FormHelperText error>
                    {t('The name "$name" is already used by another field. The new name is applied once it is unique.', { $name: activeCollision })}
                </FormHelperText>
            )}
        </>
    );
}

export default SettingsPane;
