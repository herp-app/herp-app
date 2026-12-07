import type { IElementViewVariant, ISchema, IValues, IView } from 'herp-types';
import { Text } from "herp-ui";
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import generateTemporaryHid from '../../../../../utils/generateTemporaryHid';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid, isHidOrTempId } from '../../../../../utils/helper';
import useBundleDirectory from '../../../../../utils/useBundleDirectory';
import { entityContentTypeOf } from '../../../../../utils/bundleDirectory';
import { DefaultFilterSetting } from '../DefaultFilterSetting';
import { ConfigContext } from '../../../../../app/dataContext/ConfigContext';
import { action, contentId, contentValues, formValues, hostContext } from 'herp-context';
import u from "../../../../../ui/layout/utils.module.css";
import panel from '../panel/DesignerPanel.module.css';

/**
 * @file Settings panel of the `view` slot-element variant: the picked View and its settings. The
 * default filter uses the view entity's content type with the bundle name.
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/**
 * Settings panel for the `view` slot-element variant. Renders a single
 * `FieldReference` for the View pick — going through the regular Form
 * pipeline gives the standard reference-picker UI (View & Form widget,
 * filter-by-bundle, etc.) for free.
 *
 * `filterOverride` is intentionally left out for now; a richer
 * filter-builder slots in once we land it without touching the variant's
 * persistence shape.
 */
export function ViewElementSettings({
    value, onChange,
}: {
    value: IElementViewVariant;
    onChange: (next: IElementViewVariant) => void;
}) {
    const actionRef = useRef<FormActionRef>(null);

    // Resolve the referenced view's entity so the default-filter field can load
    // the matching filterable-fields schema (Content__<bundle name>__<entity>).
    const viewHid = typeof value.viewReference === 'string'
        ? value.viewReference
        : value.viewReference ? getHid(value.viewReference) : '';
    const { data: viewDoc } = useConfiguration<IView>(
        isHidOrTempId(viewHid) ? `/views/${viewHid}` : undefined,
    );
    // The entity keeps its bundle as a hid. There is no type while the bundle list loads or when
    // the list does not know the bundle.
    const { strictNameOf } = useBundleDirectory();
    const contentType = useMemo<string | undefined>(
        () => entityContentTypeOf(viewDoc?.entity, strictNameOf),
        [viewDoc, strictNameOf],
    );

    const schema = useMemo<ISchema>(() => ({
        viewReference: {
            _hid: generateTemporaryHid('Field__reference'),
            type: 'field',
            fieldType: 'reference',
            bundle: BUNDLE,
            name: 'viewReference',
            label: 'View',
            reference: { type: 'View' },
        } as unknown as ISchema[string],
    }), []);

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__ViewElementSettings__' as unknown as IValues['_hid'],
        viewReference: value.viewReference ?? '',
    } as unknown as IValues), [value.viewReference]);

    return (
        <div className={panel.panel}>
            <Text className={`${u.px1} ${u.pt1}`} variant="subtitle2">View Element</Text>
            <ConfigContext provides={[formValues, contentValues, contentId, action, hostContext]}>
            <Form
                hid={'viewElementSettings'}
                name="viewElementSettings"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                allowDataInput
                // Editor-internal — see TextElementSettings for the longer note.
                publishContext={false}
                onChange={(next) => {
                    const ref = next.viewReference;
                    const viewReference = typeof ref === 'string'
                        ? ref
                        : ref && typeof ref === 'object' && '_hid' in (ref as object)
                            ? String((ref as { _hid?: unknown })._hid ?? '')
                            : '';
                    onChange({ ...value, viewReference });
                }}
            />
            </ConfigContext>
            {value.viewReference && (
                <div className={panel.indentedBlock}>
                    <Text className={u.mb1} variant="subtitle2">Default filter</Text>
                    <DefaultFilterSetting
                        contentType={contentType}
                        value={value.defaultFilter ?? ''}
                        onChange={(next) => onChange({ ...value, defaultFilter: next || undefined })}
                    />
                </div>
            )}
        </div>
    );
}
