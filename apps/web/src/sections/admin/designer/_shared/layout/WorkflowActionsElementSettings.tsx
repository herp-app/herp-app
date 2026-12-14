import type { IElementWorkflowActionsVariant, ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import generateTemporaryHid from '../../../../../utils/generateTemporaryHid';
import { getHid } from '../../../../../utils/helper';
import u from "../../../../../ui/layout/utils.module.css";

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/**
 * @file Settings panel of the `workflowActions` layout element (designer, 2026-11-25): an optional
 * title, the look (buttons or links), one group of start nodes only, and the workflows it leaves
 * out. A `<Form>` on a hard-coded schema, like the other element settings; an empty value is not
 * stored, so the element keeps its defaults (buttons, every group, no workflow left out).
 */

/** The element's settings without empty values. */
export function cleanWorkflowActionsSettings(values: IValues): IElementWorkflowActionsVariant {
    const text = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined);
    const exclude = (Array.isArray(values.exclude) ? values.exclude : [])
        .map((reference) => getHid(reference as Parameters<typeof getHid>[0]))
        .filter((hid): hid is string => typeof hid === 'string' && hid !== '');
    const settings: IElementWorkflowActionsVariant = {};
    const title = text(values.title);
    if (title) settings.title = title;
    if (values.style === 'link') settings.style = 'link';
    const group = text(values.group);
    if (group) settings.group = group;
    if (exclude.length > 0) settings.exclude = exclude;
    return settings;
}

export function WorkflowActionsElementSettings({
    value, onChange,
}: {
    value: IElementWorkflowActionsVariant;
    onChange: (next: IElementWorkflowActionsVariant) => void;
}) {
    const actionRef = useRef<FormActionRef>(null);
    const schema = useMemo<ISchema>(() => ({
        title: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field', fieldType: 'string', bundle: BUNDLE,
            name: 'title', label: 'Title', optional: true,
            description: 'Optional heading above the actions.',
        },
        style: {
            _hid: generateTemporaryHid('Field__enumeration'),
            type: 'field', fieldType: 'enumeration', bundle: BUNDLE,
            name: 'style', label: 'Look', optional: true,
            items: { button: 'Buttons', link: 'Links' },
        },
        group: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field', fieldType: 'string', bundle: BUNDLE,
            name: 'group', label: 'Group', optional: true,
            description: 'Only the workflows whose start node names this group.',
        },
        exclude: {
            _hid: generateTemporaryHid('Field__multiple'),
            type: 'field', fieldType: 'multiple', bundle: BUNDLE,
            name: 'exclude', label: 'Leave out', optional: true,
            description: 'Workflows this element does not show.',
            items: {
                _hid: generateTemporaryHid('Field__reference'),
                type: 'field', fieldType: 'reference', bundle: BUNDLE,
                name: 'workflow', label: 'Workflow', optional: true,
                reference: { type: 'Workflow' },
            },
        },
    } as unknown as ISchema), []);
    const initialValues = useMemo<IValues>(() => ({
        _hid: '__WorkflowActionsElementSettings__',
        title: value.title ?? '',
        style: value.style ?? 'button',
        group: value.group ?? '',
        exclude: value.exclude ?? [],
    } as unknown as IValues), [value.title, value.style, value.group, value.exclude]);
    return (
        <div className={u.p1}>
            <Text className={`${u.px1} ${u.pt1}`} variant="subtitle2">Workflow actions Element</Text>
            <Form
                hid={'workflowActionsElementSettings'}
                name="workflowActionsElementSettings"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                publishContext={false}
                onChange={(next) => onChange(cleanWorkflowActionsSettings(next))}
            />
        </div>
    );
}
