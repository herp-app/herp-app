import type { IDisplay, IElementDisplayVariant, ISchema, IValues } from 'herp-types';
import { Box, Typography } from '@mui/material';
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import type { IFormOverrides } from '../../../../../components/forms/FormInterfaces';
import generateTemporaryHid from '../../../../../utils/generateTemporaryHid';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid, isValidHid } from '../../../../../utils/helper';
import { ConfigContext } from '../../../../../app/dataContext/ConfigContext';
import { contentId as contentIdContract, contentValues, hostContext } from 'herp-context';

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/**
 * Settings panel for the `display` slot-element variant.
 *
 * Schema:
 *   - displayReference: FieldReference → Display
 *   - contentId: FieldReference → Content__<bundle>__<entity> of the picked
 *     display. Always a reference (never a bare string) so the
 *     `isDataCompatible` gate in the pill picker matches against the right
 *     target shape, and so the user can either:
 *       - pick a hardcoded content record (regular reference UI), or
 *       - drop in a `{{context(<key>:<path>)}}` template that resolves to a
 *         hid at runtime (DataInput pill).
 *     When no display is picked yet (or the loaded Display doc isn't back
 *     from the network), the reference type falls back to the generic
 *     `Content` wildcard — pills can still be inserted; the value just
 *     can't be type-narrowed yet.
 *   - wrapper: enumeration card / plain / none
 *
 * **Stable field _hids**: regenerating them on every render would unmount /
 * remount the form field whenever the display picker resolves a new entity
 * — eating focus and the half-typed `contentId` value. `idsRef` keeps a
 * single set of hids for the lifetime of the settings panel.
 */
export function DisplayElementSettings({
    value, onChange,
}: {
    value: IElementDisplayVariant;
    onChange: (next: IElementDisplayVariant) => void;
}) {
    const actionRef = useRef<FormActionRef>(null);

    // Resolve the picked display so we can derive its entity for the
    // contentId reference type. Skipped for half-typed / empty / temp hids.
    const displayHid = typeof value.displayReference === 'string'
        ? value.displayReference
        : value.displayReference
            ? getHid(value.displayReference)
            : '';
    const { data: displayDoc } = useConfiguration<IDisplay>(
        isValidHid(displayHid) ? `/displays/${displayHid}` : undefined,
    );

    // `Content__<bundle>__<entity>` is the herp content-type identifier
    // every Content record carries as its `_hid` prefix.
    const contentReferenceType = useMemo(() => {
        if (!displayDoc?.entity) return 'Content';
        const bundle = typeof displayDoc.entity.bundle === 'string'
            ? displayDoc.entity.bundle
            : getHid(displayDoc.entity.bundle as Parameters<typeof getHid>[0]);
        return `Content__${bundle}__${displayDoc.entity.name}`;
    }, [displayDoc?.entity]);

    // Stable hids — see header note.
    const idsRef = useRef<{ displayReference: string; contentId: string; wrapper: string } | null>(null);
    if (!idsRef.current) {
        idsRef.current = {
            displayReference: generateTemporaryHid('Field__reference'),
            contentId: generateTemporaryHid('Field__reference'),
            wrapper: generateTemporaryHid('Field__enumeration'),
        };
    }
    const ids = idsRef.current;

    const schema = useMemo<ISchema>(() => ({
        displayReference: {
            _hid: ids.displayReference,
            type: 'field',
            fieldType: 'reference',
            bundle: BUNDLE,
            name: 'displayReference',
            label: 'Display',
            reference: { type: 'Display' },
        } as unknown as ISchema[string],
        contentId: {
            _hid: ids.contentId,
            type: 'field',
            fieldType: 'reference',
            bundle: BUNDLE,
            name: 'contentId',
            label: 'Content',
            optional: true,
            reference: { type: contentReferenceType },
        } as unknown as ISchema[string],
        wrapper: {
            _hid: ids.wrapper,
            type: 'field',
            fieldType: 'enumeration',
            bundle: BUNDLE,
            name: 'wrapper',
            label: 'Wrapper',
            optional: true,
            items: { card: 'Card', plain: 'Plain', none: 'None' },
        } as unknown as ISchema[string],
    }), [ids, contentReferenceType]);

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__DisplayElementSettings__' as unknown as IValues['_hid'],
        displayReference: value.displayReference ?? '',
        contentId: value.contentId ?? '',
        wrapper: value.wrapper ?? 'plain',
    } as unknown as IValues), [value.displayReference, value.contentId, value.wrapper]);

    // Per-field DataInput opt-in: only `contentId` accepts pills. Globally
    // off (no `allowDataInput` on the Form) so `displayReference` and
    // `wrapper` stay plain pickers without a pill toggle. Scope locked to
    // the two runtime contexts that can produce a content hid (the
    // surrounding form/display content + the navigation `contentId` key),
    // and pill types restricted to `context` — no Date / Util pills for a
    // record reference.
    const overrides = useMemo<IFormOverrides>(() => ({
        dataInputByPath: [
            [/^contentId$/, {
                allowDataInput: true,
                // Context keys are gated by the enclosing ConfigContext now;
                // keep only the pill-type restriction (a record reference — no
                // Date / Util pills).
                scopeMerge: 'replace',
                scope: {
                    pillTypes: ['context'],
                },
            }],
        ],
    }), []);

    return (
        <Box sx={{ p: 1 }}>
            <Typography variant="subtitle2" sx={{ px: 1, pt: 1 }}>Display Element</Typography>
            <ConfigContext provides={[contentValues, contentIdContract, hostContext]}>
            <Form
                hid={'displayElementSettings'}
                name="displayElementSettings"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                // DataInput globally off — only `contentId` opts in via
                // `overrides.dataInputByPath` below. `displayReference` and
                // `wrapper` render as plain pickers (no Static/Dynamic toggle).
                overrides={overrides}
                // Editor-internal — see TextElementSettings for the longer note.
                publishContext={false}
                onChange={(next) => {
                    const dispRef = next.displayReference;
                    const displayReference = typeof dispRef === 'string'
                        ? dispRef
                        : dispRef && typeof dispRef === 'object' && '_hid' in (dispRef as object)
                            ? String((dispRef as { _hid?: unknown })._hid ?? '')
                            : '';
                    // contentId is now a FieldReference, so the form may send
                    // either a hid string OR a populated `{ _hid, … }` object
                    // depending on whether the picker resolved it; normalise
                    // both to a string for storage.
                    const cidRef = next.contentId;
                    const contentId = typeof cidRef === 'string'
                        ? cidRef
                        : cidRef && typeof cidRef === 'object' && '_hid' in (cidRef as object)
                            ? String((cidRef as { _hid?: unknown })._hid ?? '')
                            : '';
                    const wrapper = next.wrapper as IElementDisplayVariant['wrapper'] | undefined;
                    onChange({
                        ...value,
                        displayReference,
                        contentId,
                        ...(wrapper ? { wrapper } : {}),
                    });
                }}
            />
            </ConfigContext>
        </Box>
    );
}
