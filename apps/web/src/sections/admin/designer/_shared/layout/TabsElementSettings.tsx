import type { IElementTabsTab, IElementTabsVariant, ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import generateTemporaryHid from '../../../../../utils/generateTemporaryHid';
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file Settings panel of the `tabs` slot element, tabs placed in a slot: the list of tabs (label and
 * icon) and the optional frame of a placed card (label, icon, description, look, collapsing), in an
 * inner `<Form>` over a fixed schema. A tab's id names its inner slot: the form carries it along
 * unseen, so a tab keeps its content when another one is removed; a new tab gets a free id. The
 * values are static texts (translated by the renderer), so the form offers no data input.
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
/** FieldStringIcon — the icon-name picker widget. */
const ICON_WIDGET = 'FieldWidgetType.67ce1a01b3f4e7a1c0d5e001';

const textOf = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const flagOf = (value: unknown): boolean | undefined => (typeof value === 'boolean' ? value : undefined);

/** What the tabs store from their settings form: the tabs with their ids (a new tab gets the first
 *  free `tab-<n>` and the label `Tab <position>`), the frame as far as it is set, and the previous
 *  open-at-start tab. */
export function tabsSettingsFromForm(values: IValues, previous: IElementTabsVariant): IElementTabsVariant {
    const rows = Array.isArray(values.tabs) ? values.tabs as Array<Record<string, unknown> | null> : [];
    const used = new Set(rows.map((row) => row?.id).filter((id): id is string => typeof id === 'string' && id !== ''));
    let free = 1;
    const tabs = rows.map((row, index): IElementTabsTab => {
        const icon = textOf(row?.icon);
        const id = typeof row?.id === 'string' && row.id ? row.id : undefined;
        if (id) return { id, label: typeof row?.label === 'string' ? row.label : '', ...(icon ? { icon } : {}) };
        while (used.has(`tab-${free}`)) free++;
        const newId = `tab-${free}`;
        used.add(newId);
        return { id: newId, label: textOf(row?.label) ?? `Tab ${index + 1}`, ...(icon ? { icon } : {}) };
    });
    const frame: Partial<IElementTabsVariant> = {
        label: textOf(values.label),
        icon: textOf(values.icon),
        description: textOf(values.description),
        variant: textOf(values.variant) as IElementTabsVariant['variant'],
        collapsible: flagOf(values.collapsible),
        defaultOpen: flagOf(values.defaultOpen),
    };
    const set = Object.fromEntries(Object.entries(frame).filter(([, value]) => value !== undefined));
    return { tabs, ...(previous.defaultTab ? { defaultTab: previous.defaultTab } : {}), ...set };
}

export function TabsElementSettings({
    value, onChange,
}: {
    value: IElementTabsVariant;
    onChange: (next: IElementTabsVariant) => void;
}) {
    const actionRef = useRef<FormActionRef>(null);

    const schema = useMemo<ISchema>(() => {
        const iconField = (name: string, label: string) => ({
            _hid: generateTemporaryHid('Field__string'),
            type: 'field', fieldType: 'string', bundle: BUNDLE,
            name, label, optional: true,
            defaultInputWidget: { widgetType: ICON_WIDGET },
        });
        return {
            tabs: {
                _hid: generateTemporaryHid('Field__multiple'),
                type: 'field', fieldType: 'multiple', bundle: BUNDLE,
                name: 'tabs', label: 'Tabs',
                items: {
                    _hid: generateTemporaryHid('Field__document'),
                    type: 'field', fieldType: 'document', bundle: BUNDLE,
                    name: 'tab', label: 'Tab',
                    fields: {
                        label: {
                            _hid: generateTemporaryHid('Field__string'),
                            type: 'field', fieldType: 'string', bundle: BUNDLE,
                            name: 'label', label: 'Label',
                        },
                        icon: iconField('icon', 'Icon'),
                    },
                },
            } as unknown as ISchema[string],
            label: {
                _hid: generateTemporaryHid('Field__string'),
                type: 'field', fieldType: 'string', bundle: BUNDLE,
                name: 'label', label: 'Frame label', optional: true,
                description: 'With a label the tabs sit in a frame',
            } as unknown as ISchema[string],
            icon: iconField('icon', 'Frame icon') as unknown as ISchema[string],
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
        };
    }, []);

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__TabsElementSettings__' as unknown as IValues['_hid'],
        tabs: value.tabs.map((tab) => ({ id: tab.id, label: tab.label, icon: tab.icon ?? '' })),
        label: value.label ?? '',
        icon: value.icon ?? '',
        description: value.description ?? '',
        variant: value.variant ?? 'card',
        collapsible: value.collapsible ?? true,
        defaultOpen: value.defaultOpen ?? true,
    } as unknown as IValues), [value]);

    return (
        <div className={u.p1}>
            <Text className={`${u.px1} ${u.pt1}`} variant="subtitle2">Tabs</Text>
            <Form
                hid={'tabsElementSettings'}
                name="tabsElementSettings"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                // Editor-internal — see TextElementSettings for the longer note.
                publishContext={false}
                onChange={(next) => onChange(tabsSettingsFromForm(next, value))}
            />
        </div>
    );
}
