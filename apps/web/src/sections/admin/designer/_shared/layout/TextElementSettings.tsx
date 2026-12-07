import type { IElementTextVariant, ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import generateTemporaryHid from '../../../../../utils/generateTemporaryHid';
import { ConfigContext } from '../../../../../app/dataContext/ConfigContext';
import { useStandaloneConfigContracts } from './standaloneConfigContracts';
import u from "../../../../../ui/layout/utils.module.css";
import panel from '../panel/DesignerPanel.module.css';

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/**
 * Settings panel for the `text` slot-element variant. Renders an inner
 * `<Form>` over a synthetic schema so the standard data-input / pill-picker
 * pipeline applies — users get the same `{{context(<key>:<path>)}}` pill UI
 * as anywhere else in the app, instead of having to type the syntax by hand.
 *
 * Schema:
 *   - body: `string` field (data-input enabled). The pill picker writes
 *     herp-expression templates into the value.
 *   - wrapper: `enumeration` with card / plain / none.
 *
 * Two `onChange` hops:
 *   1. The Form fires `onChange(values)` whenever any sub-field changes.
 *   2. We rebuild the variant payload and forward via `props.onChange`.
 * The parent (`PlacementSettings`) wraps that into `{ text: … }` and
 * dispatches `PLACED_UPDATE`.
 */
export function TextElementSettings({
    value, onChange,
}: {
    value: IElementTextVariant;
    onChange: (next: IElementTextVariant) => void;
}) {
    const actionRef = useRef<FormActionRef>(null);
    const configContracts = useStandaloneConfigContracts();

    const schema = useMemo<ISchema>(() => ({
        body: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field',
            fieldType: 'string',
            bundle: BUNDLE,
            name: 'body',
            label: 'Body (markdown)',
            optional: true,
            // Use the Markdown editor widget (InputStringMarkdown). The
            // `defaultInputWidget` is read as a populated widget object by
            // Field.tsx; Field uses `widgetType._hid` to look up the React
            // component in `WidgetsById`, so a minimal `{ widgetType }` is
            // enough here.
            defaultInputWidget: {
                widgetType: 'FieldWidgetType.61e53d8783cb2a7fa58547c1',
            },
        } as unknown as ISchema[string],
        wrapper: {
            _hid: generateTemporaryHid('Field__enumeration'),
            type: 'field',
            fieldType: 'enumeration',
            bundle: BUNDLE,
            name: 'wrapper',
            label: 'Wrapper',
            optional: true,
            items: { card: 'Card', plain: 'Plain', none: 'None' },
        } as unknown as ISchema[string],
    }), []);

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__TextElementSettings__' as unknown as IValues['_hid'],
        body: value.body ?? '',
        wrapper: value.wrapper ?? 'plain',
    } as unknown as IValues), [value.body, value.wrapper]);

    return (
        <div className={panel.panel}>
            <Text className={`${u.px1} ${u.pt1}`} variant="subtitle2">Text Element</Text>
            {/* Host-aware ConfigContext: forms/displays expose contentId;
                dashboards (no host record) drop it. `currentUser` is always
                available. The picker gates by this allowlist — `formValues` of
                this very settings form can't leak in (publishContext={false}
                also keeps it out of the chain). */}
            <ConfigContext provides={configContracts}>
            <Form
                hid={'textElementSettings'}
                name="textElementSettings"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                allowDataInput
                // Editor-internal — don't pollute the global data-context
                // chain. Otherwise the pill picker in this same form would
                // see its own body/wrapper values under `formValues`.
                publishContext={false}
                onChange={(next) => {
                    const body = typeof next.body === 'string' ? next.body : '';
                    const wrapper = next.wrapper as IElementTextVariant['wrapper'] | undefined;
                    onChange({
                        ...value,
                        body,
                        ...(wrapper ? { wrapper } : {}),
                    });
                }}
            />
            </ConfigContext>
        </div>
    );
}
