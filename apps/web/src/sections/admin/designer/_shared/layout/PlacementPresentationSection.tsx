import type { ISchema, IValues } from 'herp-types';
import { Box, Typography } from '@mui/material';
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import T from '../../../../../components/translation/Translation';
import { toFieldDesign, toLabelPlacement } from '../../../../../components/fields/fieldPresentation';
import { useElementPlacerStateOptional } from './ElementPlacer';
import type { PlacedField } from './placedField';

/**
 * @file "Presentation" editor of a single field placement: the placement's own field design
 * (framing, incl. the key-facts cell) and label placement, written to the placement via
 * `PLACED_UPDATE` (`slot.fieldDesign` / `slot.labelPlacement` on the wire). An empty value
 * inherits: the slot's proposal, then the host default (display / form). Shown in the display
 * and the form designer alike; one placement serves both modes.
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** Hard-coded settings schema (stable hids, generated with herp-cli). Both settings are optional:
 *  an empty value means "inherit". */
const PRESENTATION_SCHEMA: ISchema = {
    fieldDesign: {
        _hid: 'Field__enumeration.6ae75a8a7afae1b1470f85ec',
        type: 'field', fieldType: 'enumeration', bundle: BUNDLE,
        name: 'fieldDesign', label: 'Field design', optional: true,
        description: 'Framing of this field. Empty inherits from the slot or the host.',
        items: {
            boxWhenLabeled: 'Box when labelled',
            box: 'Always in a box',
            none: 'No box (plain value)',
            fact: 'Key fact',
        },
    } as unknown as ISchema[string],
    labelPlacement: {
        _hid: 'Field__enumeration.6ae75a8aca153dfd9f51a37a',
        type: 'field', fieldType: 'enumeration', bundle: BUNDLE,
        name: 'labelPlacement', label: 'Label position', optional: true,
        description: 'Where the label sits. Empty inherits from the slot or the host; a widget setting wins.',
        items: { top: 'Top', left: 'Left' },
    } as unknown as ISchema[string],
};

/** Per-placement presentation override. Renders nothing without a placer or placement. */
export function PlacementPresentationSection({ placementId }: { placementId?: string }) {
    const placer = useElementPlacerStateOptional<PlacedField>();
    const actionRef = useRef<FormActionRef>(null);
    const placement = placementId
        ? placer?.state.elements.find((e) => e.id === placementId)
        : undefined;
    const fieldDesign = placement?.fieldDesign;
    const labelPlacement = placement?.labelPlacement;

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__PlacementPresentation__' as unknown as IValues['_hid'],
        ...(fieldDesign ? { fieldDesign } : {}),
        ...(labelPlacement ? { labelPlacement } : {}),
    } as unknown as IValues), [fieldDesign, labelPlacement]);

    if (!placer || !placementId || !placement) return null;

    return (
        <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1, mt: 1 }}>
            <Typography variant="subtitle2" sx={{ px: 0.5 }}><T>Presentation</T></Typography>
            <Form
                // Schema-initial-only: remount per placement so it seeds from the selected one.
                key={placementId}
                hid={'placementPresentation'}
                name="placementPresentation"
                schema={PRESENTATION_SCHEMA}
                values={initialValues}
                actionRef={actionRef}
                // Editor-internal — don't publish these into the data-context chain.
                publishContext={false}
                onChange={(next) => {
                    // The form omits empty values: absent = inherit → the key is cleared
                    // (the syncs send it as null).
                    const data: Partial<PlacedField> = {
                        fieldDesign: toFieldDesign(next.fieldDesign),
                        labelPlacement: toLabelPlacement(next.labelPlacement),
                    };
                    placer.dispatch({ type: 'PLACED_UPDATE', id: placementId, data });
                }}
            />
        </Box>
    );
}
