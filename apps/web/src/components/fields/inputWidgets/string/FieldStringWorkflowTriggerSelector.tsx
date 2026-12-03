import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues, IWorkflow } from 'herp-types';
import { Select, type SelectOption } from 'herp-ui';
import { useMemo } from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { useFormField } from '../../../forms/formContext/FormContext';
import { useT } from '../../../translation/Translation';
import { isFieldInputDisabled } from '../../FieldUtils';
import { getHid, isHidOrTempId } from '../../../../utils/helper';
import useConfiguration from '../../../../utils/useConfiguration';
import { QUIET_FORBIDDEN } from '../../../../utils/quietStatuses';
import { useFieldPresentation } from '../../fieldPresentation';
import { entityPathOf } from './fieldSelectorPath';
import { triggerOptionsOf } from './workflowTriggerOptions';
import styles from '../inputSpacing.module.css';

/**
 * @file Input widget that picks the key of a trigger of a workflow, instead of typing it. The
 * workflow comes from a reference field of the same form (`workflowField`, a sibling's name or a
 * path from the form root, the same rule as entityPathOf). It offers the keyed triggers of one
 * source (`source`, manual by default). The widget is situational: it is locked while no workflow
 * is chosen, and it shows nothing when the workflow has no keyed trigger and no key is stored,
 * because there is nothing to choose then. A stored key the workflow no longer has stays visible,
 * so it can be seen and cleared.
 */

interface IWorkflowTriggerSelectorConfiguration extends IValues {
    /** The field that holds the workflow reference. Defaults to "workflow". */
    workflowField?: string;
    /** Which triggers are offered: manual (default), menu or mobile. */
    source?: string;
}

function FieldStringWorkflowTriggerSelector(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IWorkflowTriggerSelectorConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onBlur, onFocus, error, errorShow, editedUsers, widget, formConfiguration } = props;
    const path = useMemo(() => props.path ?? [], [props.path]);
    const fieldValue = typeof value === "string" && value !== "" ? value : null;

    const workflowField = widget?.configuration?.workflowField || 'workflow';
    const source = widget?.configuration?.source || 'manual';
    const workflowState = useFormField(entityPathOf(workflowField, path.map(String)));
    const workflowHid = getHid(workflowState?.value as IValues | string | undefined);
    const hasWorkflow = isHidOrTempId(workflowHid);
    // A user without the read right on the workflow gets no list; that is no fault to report.
    const { data: workflow } = useConfiguration<IWorkflow>(hasWorkflow ? `/workflows/${workflowHid}` : undefined, QUIET_FORBIDDEN);

    const options: SelectOption[] = useMemo(() => {
        const triggers = triggerOptionsOf(workflow, source);
        const known = triggers.map((trigger) => {
            const text = trigger.label === trigger.key ? trigger.key : `${t(trigger.label)} (${trigger.key})`;
            return { value: trigger.key, label: text, textLabel: text };
        });
        // A stored key the workflow no longer has: kept as an entry, so the box shows it.
        if (fieldValue !== null && !triggers.some((trigger) => trigger.key === fieldValue)) {
            known.push({ value: fieldValue, label: fieldValue, textLabel: fieldValue });
        }
        return known;
    }, [workflow, source, fieldValue, t]);

    // A left label row labels the box, so the widget drops its own label.
    const { externalLabel, compact } = useFieldPresentation();

    // Nothing to choose: the workflow has no keyed trigger of this source.
    if (hasWorkflow && options.length === 0) return null;

    const invalid = !!(errorShow && error);
    const label = externalLabel ? undefined : t(field.label);
    const className = compact || externalLabel ? undefined : label ? styles.spacingNormalLabelled : styles.spacingNormal;

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <Select
            id={getHid(field._hid)}
            className={className}
            label={label}
            hideLabel={externalLabel}
            helperText={invalid && error ? t(error) : field.description && !compact ? t(field.description) : undefined}
            error={invalid}
            required={!field.optional}
            disabled={isFieldInputDisabled(field, formConfiguration) || !hasWorkflow}
            size={compact ? "small" : undefined}
            options={options}
            value={fieldValue}
            onValueChange={(next) => { onChange(next, path); }}
            onFocus={onFocus}
            onBlur={() => { onBlur(fieldValue ?? ""); }}
            emptyOption={field.optional ? t("None") : undefined}
        />
    </FieldEditedUsersDefaultWrapper>;
}

// Can drop its own label for a left label row: the container decides.
FieldStringWorkflowTriggerSelector.labelPlacement = 'inherit' as const;

export default FieldStringWorkflowTriggerSelector;
