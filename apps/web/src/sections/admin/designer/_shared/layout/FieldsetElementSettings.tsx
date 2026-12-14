import type { IElementFieldsetVariant, ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import generateTemporaryHid from '../../../../../utils/generateTemporaryHid';
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file Settings panel of the `fieldset` slot element, a card placed in a slot: label, icon,
 * description, look (section, bordered, card), collapsible and open at start, in an inner `<Form>`
 * over a fixed schema. The values are static texts (translated by the renderer), so the form offers
 * no data input.
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
/** FieldStringIcon — the icon-name picker widget. */
const ICON_WIDGET = 'FieldWidgetType.67ce1a01b3f4e7a1c0d5e001';

export function FieldsetElementSettings({
    value, onChange,
}: {
    value: IElementFieldsetVariant;
    onChange: (next: IElementFieldsetVariant) => void;
}) {
    const actionRef = useRef<FormActionRef>(null);

    const schema = useMemo<ISchema>(() => ({
        label: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field', fieldType: 'string', bundle: BUNDLE,
            name: 'label', label: 'Label',
        } as unknown as ISchema[string],
        icon: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field', fieldType: 'string', bundle: BUNDLE,
            name: 'icon', label: 'Icon', optional: true,
            defaultInputWidget: { widgetType: ICON_WIDGET },
        } as unknown as ISchema[string],
        description: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field', fieldType: 'string', bundle: BUNDLE,
            name: 'description', label: 'Description', optional: true,
        } as unknown as ISchema[string],
        variant: {
            _hid: generateTemporaryHid('Field__enumeration'),
            type: 'field', fieldType: 'enumeration', bundle: BUNDLE,
            name: 'variant', label: 'Look', optional: true,
            items: { section: 'Section', bordered: 'Bordered', card: 'Card' },
        } as unknown as ISchema[string],
        collapsible: {
            _hid: generateTemporaryHid('Field__boolean'),
            type: 'field', fieldType: 'boolean', bundle: BUNDLE,
            name: 'collapsible', label: 'Collapsible', optional: true,
        } as unknown as ISchema[string],
        defaultOpen: {
            _hid: generateTemporaryHid('Field__boolean'),
            type: 'field', fieldType: 'boolean', bundle: BUNDLE,
            name: 'defaultOpen', label: 'Open at start', optional: true,
        } as unknown as ISchema[string],
    }), []);

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__FieldsetElementSettings__' as unknown as IValues['_hid'],
        label: value.label ?? '',
        icon: value.icon ?? '',
        description: value.description ?? '',
        variant: value.variant ?? 'section',
        collapsible: value.collapsible ?? true,
        defaultOpen: value.defaultOpen ?? true,
    } as unknown as IValues), [value.label, value.icon, value.description, value.variant, value.collapsible, value.defaultOpen]);

    return (
        <div className={u.p1}>
            <Text className={`${u.px1} ${u.pt1}`} variant="subtitle2">Card</Text>
            <Form
                hid={'fieldsetElementSettings'}
                name="fieldsetElementSettings"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                // Editor-internal — see TextElementSettings for the longer note.
                publishContext={false}
                onChange={(next) => {
                    const text = (key: string) => (typeof next[key] === 'string' && next[key] ? next[key] as string : undefined);
                    const flag = (key: string) => (typeof next[key] === 'boolean' ? next[key] as boolean : undefined);
                    onChange({
                        label: text('label') ?? '',
                        icon: text('icon'),
                        description: text('description'),
                        variant: text('variant') as IElementFieldsetVariant['variant'],
                        collapsible: flag('collapsible'),
                        defaultOpen: flag('defaultOpen'),
                    });
                }}
            />
        </div>
    );
}
