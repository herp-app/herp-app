import type { IField, IFieldsInputWidgetProps } from 'herp-types';
import { Text } from "herp-ui";
import { useContext, useMemo } from 'react';
import T from '../../../../../components/translation/Translation';
import FieldPreview from '../field/FieldPreview';
import { FieldEditContext } from './WidgetChooser';
import u from "../../../../../ui/layout/utils.module.css";

/**
 * Form-widget override for the `defaultValue` schema path.
 *
 * Renders the parent field's chosen input widget over the current
 * `defaultValue`, so the user enters the default through the same UI the
 * field will use in production. Mounts via `<FieldPreview>` (input mode), so
 * widget-config changes flow through `FieldPreview`'s own resetSignal path
 * — no parent-form remount needed when the chosen widget changes.
 *
 * @file Default value input of the field settings, shown in the field's own input widget (herp-ui,
 * handover 10.10).
 */
function DefaultValueOverride(props: IFieldsInputWidgetProps<unknown>) {
    const { value, onChange, field: settingsField } = props;
    const ctx = useContext(FieldEditContext);

    // Build a synthetic field for the preview that wears the parent's chosen
    // widget. The parent context already merges any pending DesignerSave
    // changes into `ctx.field`, so `resolvedInputWidget` reflects the current
    // user pick (live).
    const fieldForPreview = useMemo<IField | undefined>(() => {
        if (!ctx) return undefined;
        if (ctx.resolvedInputWidget) {
            return { ...ctx.field, defaultInputWidget: ctx.resolvedInputWidget } as IField;
        }
        return ctx.field;
    }, [ctx]);

    if (!ctx || !fieldForPreview) return null;

    return (
        <div className={u.my1}>
            <Text className={`${u.block} ${u.mb05}`} variant="caption" color="muted">
                <T>{settingsField.label}</T>
            </Text>
            <FieldPreview
                field={fieldForPreview}
                mode="input"
                initialValue={value}
                onValueChange={(v) => onChange(v)}
            />
        </div>
    );
}

export default DefaultValueOverride;
