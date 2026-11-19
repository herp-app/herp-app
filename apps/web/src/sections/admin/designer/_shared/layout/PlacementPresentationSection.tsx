import type { ISchema, IValues } from 'herp-types';
import { Box, Typography } from '@mui/material';
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import T from '../../../../../components/translation/Translation';
import { toLabelPlacement } from '../../../../../components/fields/fieldPresentation';
import useFormResync from '../../../../../components/forms/useFormResync';
import { useElementPlacerStateOptional } from './ElementPlacer';
import type { PlacedField } from './placedField';

/**
 * @file "Presentation" editor of a single field placement: the placement's own label placement,
 * written to the placement via `PLACED_UPDATE` (`slot.labelPlacement` on the wire). An empty value
 * inherits: the slot's proposal, then the host default (display / form). Shown in the display
 * and the form designer alike; one placement serves both modes. The form is filled again after an
 * undo or redo, so it never writes an undone value back. Still MUI (Box, Typography): it matches the
 * MUI sections of the field panel around it and moves to herp-ui with the designer sweep.
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** Hard-coded settings schema (stable hids, generated with herp-cli). The setting is optional:
 *  an empty value means "inherit". */
const PRESENTATION_SCHEMA: ISchema = {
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
    const labelPlacement = placement?.labelPlacement;

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__PlacementPresentation__' as unknown as IValues['_hid'],
        ...(labelPlacement ? { labelPlacement } : {}),
    } as unknown as IValues), [labelPlacement]);
    // Filled again when the value changes from outside the form (an undo or redo).
    const shown = useMemo(() => ({ labelPlacement: labelPlacement ?? null }), [labelPlacement]);
    const { resetSignal, formSent } = useFormResync(shown);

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
                resetSignal={resetSignal}
                actionRef={actionRef}
                // Editor-internal — don't publish these into the data-context chain.
                publishContext={false}
                onChange={(next) => {
                    // The form omits empty values: absent = inherit → the key is cleared
                    // (the syncs send it as null).
                    const data: Partial<PlacedField> = {
                        labelPlacement: toLabelPlacement(next.labelPlacement),
                    };
                    formSent({ labelPlacement: data.labelPlacement ?? null });
                    placer.dispatch({ type: 'PLACED_UPDATE', id: placementId, data });
                }}
            />
        </Box>
    );
}
