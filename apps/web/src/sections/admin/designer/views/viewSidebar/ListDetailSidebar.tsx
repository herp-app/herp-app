import type { IField, ISchema, IValues, IView, IViewListDetail } from 'herp-types';
import { Typography } from '@mui/material';
import { useCallback, useMemo } from 'react';
import Form from '../../../../../components/forms/Form';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../../ui/loadingIndicators/LoadingConfiguration';
import { getHid } from '../../../../../utils/helper';

/**
 * @file List-and-detail bindings of the view designer: the display every list item is drawn with
 * and the detail action (a menu whose display or edit form opens the selected record in the pane).
 * Edited with a <Form> on the view schema's own `viewType.listDetail` fields.
 */

const BINDING_FIELDS = ['display', 'detailAction'] as const;
type BindingKey = typeof BINDING_FIELDS[number];

/** The sub-schema of a block / document field definition, if it carries one. */
function subSchema(field: IField | undefined): ISchema | undefined {
    const fields = field?.fields;
    return fields && typeof fields === 'object' ? fields as ISchema : undefined;
}

export function ListDetailSidebar({
    view, onViewTypeChange,
}: {
    view: IView;
    onViewTypeChange: (next: IView['viewType']) => void;
}) {
    const { data: schemaLoaded, isLoading } = useConfiguration<{ schema: ISchema }>('/views/schema');
    const listDetail = view.viewType?.listDetail;

    const schemaForForm = useMemo<ISchema | undefined>(() => {
        const listDetailFields = subSchema(subSchema(schemaLoaded?.schema?.viewType)?.listDetail);
        if (!listDetailFields) return undefined;
        const out: ISchema = {};
        for (const key of BINDING_FIELDS) {
            if (listDetailFields[key]) out[key] = listDetailFields[key];
        }
        // No entity filter on the display picker: the reference widget checks the
        // stored value against the filter with the loaded display, whose `entity`
        // is an object, so the check fails and the widget clears the display on
        // first mount — opening a saved view would drop it.
        return out;
    }, [schemaLoaded]);

    const current = useMemo<Record<BindingKey, string | undefined>>(() => ({
        display: getHid(listDetail?.display) || undefined,
        detailAction: getHid(listDetail?.detailAction) || undefined,
    }), [listDetail?.display, listDetail?.detailAction]);

    const values = useMemo<IValues>(() => {
        const out: IValues = { _hid: '' };
        for (const key of BINDING_FIELDS) {
            if (current[key]) out[key] = current[key];
        }
        return out;
    }, [current]);

    const handleChange = useCallback((formValues: IValues) => {
        if (!listDetail) return;
        const next: Record<string, unknown> = { ...listDetail };
        let changed = false;
        for (const key of BINDING_FIELDS) {
            // The form omits a cleared field from its payload.
            const picked = getHid(formValues[key]) || undefined;
            if (picked === current[key]) continue;
            changed = true;
            // A cleared pick is kept as '' (like the kanban edit form): an
            // omitted key would let the update merge keep the stored reference.
            next[key] = picked ?? '';
        }
        if (!changed) return;
        onViewTypeChange({
            ...view.viewType,
            listDetail: next as unknown as IViewListDetail,
        });
    }, [listDetail, current, view.viewType, onViewTypeChange]);

    if (!listDetail) return null;
    if (isLoading) return <LoadingConfiguration />;
    if (!schemaForForm) {
        return (
            <Typography variant="caption" color="text.secondary">
                <T>The list and detail settings could not be loaded.</T>
            </Typography>
        );
    }

    return (
        <Form
            hid="viewListDetailSettings"
            name="viewListDetailSettings"
            schema={schemaForForm}
            values={values}
            onChange={handleChange}
            showSaveButton={false}
            // Editor-internal — don't publish these into the data-context chain.
            publishContext={false}
        />
    );
}
