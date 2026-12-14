import type { IElementBadgeVariant, ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import type { IFormOverrides } from '../../../../../components/forms/FormInterfaces';
import generateTemporaryHid from '../../../../../utils/generateTemporaryHid';
import { ConfigContext } from '../../../../../app/dataContext/ConfigContext';
import { useStandaloneConfigContracts } from './standaloneConfigContracts';
import u from "../../../../../ui/layout/utils.module.css";
import panel from '../panel/DesignerPanel.module.css';

/**
 * @file Settings panel of the `badge` slot element: text (with data input), colour (the colour
 * picker, checked as a colour), icon and wrapper, in an inner `<Form>`.
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
/** FieldStringIcon — the icon-name picker widget. */
const ICON_WIDGET = 'FieldWidgetType.67ce1a01b3f4e7a1c0d5e001';
/** FieldStringColor — the color picker widget (the ten herp-ui colours and a free hex). */
const COLOR_WIDGET = 'FieldWidgetType.67ce1a01b3f4e7a1c0d5e003';

/**
 * Settings panel for the `badge` slot-element variant. Inner `<Form>` over a
 * synthetic schema so the standard widgets + pill picker apply (mirrors
 * TextElementSettings / DisplayElementSettings).
 *
 * Schema:
 *   - text: string, data-input enabled (pill picker for `{{context(...)}}`).
 *   - color: the colour picker, checked as a colour (`isColorValue`).
 *   - icon: string with the icon-picker widget.
 *   - wrapper: enumeration card / plain / none.
 *
 * Data input is opted in per-path on `text` only (via `overrides`), so the
 * color/icon/wrapper pickers stay plain widgets without a pill toggle.
 */
export function BadgeElementSettings({
    value, onChange,
}: {
    value: IElementBadgeVariant;
    onChange: (next: IElementBadgeVariant) => void;
}) {
    const actionRef = useRef<FormActionRef>(null);
    const configContracts = useStandaloneConfigContracts();

    const schema = useMemo<ISchema>(() => ({
        text: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field', fieldType: 'string', bundle: BUNDLE,
            name: 'text', label: 'Text',
            // Start in data-input (dynamic) mode so the `/` pill selector is
            // available immediately. `store` keeps the template literal — the
            // LayoutBadge renderer resolves it against the data context.
            expressions: { mode: 'store', allowed: ['context', 'date', 'translation', 'config', 'user'] },
        } as unknown as ISchema[string],
        color: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field', fieldType: 'string', bundle: BUNDLE,
            name: 'color', label: 'Color', optional: true,
            options: { format: 'color' },
            defaultInputWidget: { widgetType: COLOR_WIDGET },
        } as unknown as ISchema[string],
        icon: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field', fieldType: 'string', bundle: BUNDLE,
            name: 'icon', label: 'Icon', optional: true,
            defaultInputWidget: { widgetType: ICON_WIDGET },
        } as unknown as ISchema[string],
        wrapper: {
            _hid: generateTemporaryHid('Field__enumeration'),
            type: 'field', fieldType: 'enumeration', bundle: BUNDLE,
            name: 'wrapper', label: 'Wrapper', optional: true,
            items: { card: 'Card', plain: 'Plain', none: 'None' },
        } as unknown as ISchema[string],
    }), []);

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__BadgeElementSettings__' as unknown as IValues['_hid'],
        text: value.text ?? '',
        color: value.color ?? '',
        icon: value.icon ?? '',
        wrapper: value.wrapper ?? 'plain',
    } as unknown as IValues), [value.text, value.color, value.icon, value.wrapper]);

    // Data input is on globally (so `text`, a FieldStringDefault, renders its
    // lexical `/` pill editor — that widget reads the form-level flag, not the
    // per-path scope). Turn it OFF for the color / icon / wrapper pickers so they
    // stay plain widgets without a Static/Dynamic toggle.
    const overrides = useMemo<IFormOverrides>(() => ({
        dataInputByPath: [
            [/^color$/, { allowDataInput: false }],
            [/^icon$/, { allowDataInput: false }],
            [/^wrapper$/, { allowDataInput: false }],
        ],
    }), []);

    return (
        <div className={panel.panel}>
            <Text className={`${u.px1} ${u.pt1}`} variant="subtitle2">Badge Element</Text>
            {/* Host-aware ConfigContext: dashboards (entity-less) drop contentId;
                currentUser is always available. See useStandaloneConfigContracts. */}
            <ConfigContext provides={configContracts}>
            <Form
                hid={'badgeElementSettings'}
                name="badgeElementSettings"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                allowDataInput
                overrides={overrides}
                // Editor-internal — see TextElementSettings for the longer note.
                publishContext={false}
                onChange={(next) => {
                    const text = typeof next.text === 'string' ? next.text : '';
                    const color = typeof next.color === 'string' && next.color ? next.color : undefined;
                    const icon = typeof next.icon === 'string' && next.icon ? next.icon : undefined;
                    const wrapper = next.wrapper as IElementBadgeVariant['wrapper'] | undefined;
                    onChange({
                        ...value,
                        text,
                        ...(color ? { color } : { color: undefined }),
                        ...(icon ? { icon } : { icon: undefined }),
                        ...(wrapper ? { wrapper } : {}),
                    });
                }}
            />
            </ConfigContext>
        </div>
    );
}
