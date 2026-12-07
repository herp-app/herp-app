import type { IElementMessageVariant, ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import type { IFormOverrides } from '../../../../../components/forms/FormInterfaces';
import generateTemporaryHid from '../../../../../utils/generateTemporaryHid';
import u from "../../../../../ui/layout/utils.module.css";
import panel from '../panel/DesignerPanel.module.css';

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
/** FieldStringIcon — the icon-name picker widget. */
const ICON_WIDGET = 'FieldWidgetType.67ce1a01b3f4e7a1c0d5e001';

/**
 * Settings panel for the `message` slot-element variant. Inner `<Form>` over a
 * synthetic schema (mirrors TextElementSettings / BadgeElementSettings).
 *
 * Schema:
 *   - severity: enumeration (error / warning / success / info) — drives the
 *     default icon + color in the renderer.
 *   - title / body: string, data-input enabled (pill picker).
 *   - icon: string with the icon-picker widget (overrides severity default).
 *   - wrapper: enumeration card / plain / none.
 *
 * Data input is opted in per-path on `title` / `body` only, so the
 * severity/icon/wrapper pickers stay plain widgets.
 */
export function MessageElementSettings({
    value, onChange,
}: {
    value: IElementMessageVariant;
    onChange: (next: IElementMessageVariant) => void;
}) {
    const actionRef = useRef<FormActionRef>(null);

    const schema = useMemo<ISchema>(() => ({
        severity: {
            _hid: generateTemporaryHid('Field__enumeration'),
            type: 'field', fieldType: 'enumeration', bundle: BUNDLE,
            name: 'severity', label: 'Severity',
            items: { error: 'Error', warning: 'Warning', success: 'Success', info: 'Info' },
        } as unknown as ISchema[string],
        title: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field', fieldType: 'string', bundle: BUNDLE,
            name: 'title', label: 'Title', optional: true,
            // Start in data-input mode so the `/` pill selector is available
            // immediately; `store` keeps the template literal (resolved at render).
            expressions: { mode: 'store', allowed: ['context', 'date', 'translation', 'config', 'user'] },
        } as unknown as ISchema[string],
        body: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field', fieldType: 'string', bundle: BUNDLE,
            name: 'body', label: 'Body',
            expressions: { mode: 'store', allowed: ['context', 'date', 'translation', 'config', 'user'] },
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
        _hid: '__MessageElementSettings__' as unknown as IValues['_hid'],
        severity: value.severity ?? 'info',
        title: value.title ?? '',
        body: value.body ?? '',
        icon: value.icon ?? '',
        wrapper: value.wrapper ?? 'plain',
    } as unknown as IValues), [value.severity, value.title, value.body, value.icon, value.wrapper]);

    // Data input is on globally (so `title` / `body`, FieldStringDefault, render
    // their lexical `/` pill editor — that widget reads the form-level flag, not
    // the per-path scope). Turn it OFF for the severity / icon / wrapper pickers.
    const overrides = useMemo<IFormOverrides>(() => ({
        dataInputByPath: [
            [/^severity$/, { allowDataInput: false }],
            [/^icon$/, { allowDataInput: false }],
            [/^wrapper$/, { allowDataInput: false }],
        ],
    }), []);

    return (
        <div className={panel.panel}>
            <Text className={`${u.px1} ${u.pt1}`} variant="subtitle2">Message Element</Text>
            <Form
                hid={'messageElementSettings'}
                name="messageElementSettings"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                allowDataInput
                overrides={overrides}
                // Editor-internal — see TextElementSettings for the longer note.
                publishContext={false}
                onChange={(next) => {
                    const severity = (next.severity as IElementMessageVariant['severity']) || 'info';
                    const title = typeof next.title === 'string' && next.title ? next.title : undefined;
                    const body = typeof next.body === 'string' ? next.body : '';
                    const icon = typeof next.icon === 'string' && next.icon ? next.icon : undefined;
                    const wrapper = next.wrapper as IElementMessageVariant['wrapper'] | undefined;
                    onChange({
                        ...value,
                        severity,
                        ...(title ? { title } : { title: undefined }),
                        body,
                        ...(icon ? { icon } : { icon: undefined }),
                        ...(wrapper ? { wrapper } : {}),
                    });
                }}
            />
        </div>
    );
}
