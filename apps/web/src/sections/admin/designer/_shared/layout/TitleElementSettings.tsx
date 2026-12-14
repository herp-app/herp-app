import type { ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import generateTemporaryHid from '../../../../../utils/generateTemporaryHid';
import u from "../../../../../ui/layout/utils.module.css";
import panel from '../panel/DesignerPanel.module.css';

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/**
 * Settings panel for slot-element variants whose only option is an optional
 * section title (`versions` / `usages`). A one-field `<Form>` — same input
 * pipeline as the other element settings, no bespoke widgetry.
 */
export function TitleElementSettings({
    value, onChange, heading,
}: {
    value: { title?: string };
    onChange: (next: { title?: string }) => void;
    heading: string;
}) {
    const actionRef = useRef<FormActionRef>(null);

    const schema = useMemo<ISchema>(() => ({
        title: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field',
            fieldType: 'string',
            bundle: BUNDLE,
            name: 'title',
            label: 'Title',
            description: 'Optional section heading (defaults to the element name).',
            optional: true,
        } as unknown as ISchema[string],
    }), []);

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__TitleElementSettings__' as unknown as IValues['_hid'],
        title: value.title ?? '',
    } as unknown as IValues), [value.title]);

    return (
        <div className={panel.panel}>
            <Text className={`${u.px1} ${u.pt1}`} variant="subtitle2">{heading}</Text>
            <Form
                hid={'titleElementSettings'}
                name="titleElementSettings"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                publishContext={false}
                onChange={(next) => {
                    const title = typeof next.title === 'string' ? next.title : '';
                    onChange({ ...value, title });
                }}
            />
        </div>
    );
}
