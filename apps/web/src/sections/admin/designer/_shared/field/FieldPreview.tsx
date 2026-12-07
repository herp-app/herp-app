import type { IField, IFieldMultiple, IFieldWidget, ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FormValidationModes } from 'herp-types';
import { capitalizeFirstLetter, getHid, isOfType } from '../../../../../utils/helper';
import fieldDisplayWidgets, { getDisplayWidgetById } from '../../../../../components/fields/displayWidgets';
import { getAppDisplayWidget } from '../../../../../components/fields/appWidgets/AppWidgetDisplay';
import { TranslationProvider } from '../../../../../components/translation/Translation';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import { resolveLabelPlacement } from 'herp-types/utils';
import { FieldPresentationScope, toLabelPlacement, useFieldPresentation } from '../../../../../components/fields/fieldPresentation';
import styles from './FieldPreview.module.css';

/**
 * @file Reusable single-field preview.
 *
 * INPUT mode mounts a real `<Form>` so all widget classes work uniformly:
 * single widgets (props.onChange), combined-multi widgets (formActions via
 * FormProvider), wrapper-multi widgets (FieldsLayer-based, e.g.
 * FieldMultipleDefault). Document/block fields render their default widgets
 * automatically — no special-casing needed.
 *
 * DISPLAY mode mounts the resolved display widget directly (display widgets
 * are read-only and don't need a Form).
 *
 * Without an `initialValue` the input preview starts with the value not there
 * (undefined), so the field's default shows as it would in a new record — the
 * form fills a default only for a missing value, never over an explicit null.
 *
 * Both modes show the presentation the enclosing designer proposes (host default, slot,
 * placement — see `fieldPresentation`): the input form takes it as its host defaults, the display
 * widget gets the per-field scope `FieldDisplay` gives it at runtime. Outside a designer canvas
 * nothing is proposed, so the preview looks as before.
 *
 * The input form publishes nothing into the data context (`publishContext={false}`): it is designer
 * scaffolding, not a record. Published, its one-field schema would replace the record schema of
 * the designer scope it sits in (e.g. the `formValues` the prefix/suffix pill picker offers).
 *
 * Pair with `<PreviewSlot>` when the consumer expects to switch the chosen
 * widget on the same field — see `PreviewSlot` for the unmount/remount race
 * mitigation. Its own boxes (the empty slot between two mounts, the fallback) are CSS-module
 * classes (herp-ui, handover 10.10).
 */

export type FieldPreviewMode = 'input' | 'display';

export interface FieldPreviewProps {
    field: IField;
    /** Widget override — usually the chosen widget from a chooser. If absent,
     *  the field's `defaultInputWidget` / `defaultDisplayWidget` is used. */
    widget?: IFieldWidget | null;
    mode?: FieldPreviewMode;
    /** Initial value seeded into the form on mount. */
    initialValue?: unknown;
    /** Fires when the in-preview value changes (input mode only). Lift this
     *  state above any `key`-driven remount so values survive widget switches. */
    onValueChange?: (value: unknown) => void;
}

export default function FieldPreview(props: FieldPreviewProps) {
    const { mode = 'input' } = props;
    const widgetKey = props.widget?.widgetType ? String(getHid(props.widget.widgetType)) : 'default';
    const resetKey = `${props.field.name}::${widgetKey}::${mode}`;
    return (
        <TranslationProvider enabled={false}>
            <PreviewErrorBoundary resetKey={resetKey}>
                {mode === 'input'
                    ? <FieldPreviewInputForm {...props} />
                    : <FieldPreviewDisplayDirect {...props} />}
            </PreviewErrorBoundary>
        </TranslationProvider>
    );
}

/**
 * Two-Phase-Mount wrapper around `<FieldPreview>`.
 *
 * MUI Autocomplete + Popper render to a portal in `document.body`. Switching
 * widgets unmounts the old widget and mounts the new one in the same tick;
 * under React 18 strict-mode dev, the Popper portal cleanup races with the
 * remount and throws `Node.removeChild: not a child`. Splitting unmount and
 * remount across two animation frames lets MUI's effect cleanup finish before
 * the new tree mounts.
 */
export function PreviewSlot(props: { slotKey: string } & FieldPreviewProps) {
    const { slotKey, ...rest } = props;
    const [shownKey, setShownKey] = useState<string>(slotKey);

    useEffect(() => {
        if (shownKey === slotKey) return;
        setShownKey('');
        const raf = requestAnimationFrame(() => setShownKey(slotKey));
        return () => cancelAnimationFrame(raf);
    }, [slotKey, shownKey]);

    if (!shownKey) return <div className={styles.slotPlaceholder} />;
    return <FieldPreview key={shownKey} {...rest} />;
}

// ── Input mode: real <Form> ─────────────────────────────────────────

function FieldPreviewInputForm({ field, widget, initialValue, onValueChange }: FieldPreviewProps) {
    const previewField = useMemo<IField>(() => buildPreviewField(field, widget, 'input'), [field, widget]);
    const schema = useMemo<ISchema>(() => ({ [field.name]: previewField }), [field.name, previewField]);
    const values = useMemo<IValues>(
        // No initial value is a value not there (undefined), never a cleared one (null): the form
        // fills the field's default only for the former.
        () => ({ _hid: '', [field.name]: initialValue }),
        [field.name, initialValue],
    );
    const handleChange = useCallback((vals: IValues) => {
        onValueChange?.(vals[field.name]);
    }, [field.name, onValueChange]);

    // Form is schema-initial-only (see Provider.tsx). When the widget config
    // changes for the *same* widget type (settings form edits), bump the
    // resetSignal so the FormProvider re-seeds atoms with the new schema —
    // otherwise live setting edits would never reach the rendered widget.
    // Widget-type switches don't need this path: PreviewSlot remounts the
    // whole subtree via slotKey, so this component is fresh.
    const [resetSignal, setResetSignal] = useState(0);
    const previousFieldRef = useRef(previewField);
    useEffect(() => {
        if (previousFieldRef.current === previewField) return;
        previousFieldRef.current = previewField;
        setResetSignal((s) => s + 1);
    }, [previewField]);

    // Suppress the default Save button — Form's <FormAction> renders nothing
    // when given an `actionRef`. We never call into the ref; this is a pure
    // signal to hide the submit affordance for previews.
    const actionRef = useRef<FormActionRef>(null);

    // The inner form opens its own host boundary; hand it what the designer proposes, so the
    // preview resolves its field like the runtime form would.
    const { labelProposal } = useFieldPresentation();
    const hostPresentation = useMemo(() => ({ labelPlacement: labelProposal }), [labelProposal]);

    return (
        <Form
            appliesOnChange={false}
            hostPresentation={hostPresentation}
            hid="preview"
            name="fieldPreview"
            schema={schema}
            values={values}
            onChange={handleChange}
            configuration={{ mode: FormValidationModes.create }}
            resetSignal={resetSignal}
            actionRef={actionRef}
            // A preview is no record: it must not replace the designer's `formValues`.
            publishContext={false}
        />
    );
}

// ── Display mode: direct mount ──────────────────────────────────────

function FieldPreviewDisplayDirect({ field, widget, initialValue }: FieldPreviewProps) {
    // Effective widget: explicit prop wins, otherwise fall back to the field's
    // own `defaultDisplayWidget` if it's an embedded IFieldWidget object. Hid-
    // string references can't be resolved here — callers that need live
    // config should pre-resolve via `useResolvedWidget` and pass the widget in.
    const effectiveWidget = useMemo<IFieldWidget | null>(() => {
        if (widget && typeof widget === 'object' && 'widgetType' in widget) {
            return widget as IFieldWidget;
        }
        const fallback = field.defaultDisplayWidget;
        if (fallback && typeof fallback === 'object' && 'widgetType' in fallback) {
            return fallback as IFieldWidget;
        }
        return null;
    }, [widget, field]);
    const WidgetComponent = useMemo(
        () => resolveDisplayWidget(field, effectiveWidget),
        [field, effectiveWidget],
    );
    const displayConfig = effectiveWidget?.configuration ?? {};
    // Resolved like `FieldDisplay` does at runtime: instance setting > widget type default > the
    // designer's proposal > system default.
    const { labelProposal } = useFieldPresentation();
    const labelPlacement = resolveLabelPlacement({
            instance: toLabelPlacement(effectiveWidget?.configuration?.labelPlacement),
            type: WidgetComponent.labelPlacement,
            proposal: labelProposal,
        });
    return (
        <FieldPresentationScope labelPlacement={labelPlacement}>
            <WidgetComponent
                id="preview"
                field={field}
                widget={effectiveWidget ?? undefined}
                display={displayConfig}
                value={initialValue ?? null}
            />
        </FieldPresentationScope>
    );
}

// ── Helpers ─────────────────────────────────────────────────────────

// Placeholder widget used to bypass the Field.tsx step-4 fallback for multiple
// hosts. Has a non-existent widgetType so item-level lookup returns undefined,
// causing item rendering to fall back to default-by-type.
const ITEMS_PLACEHOLDER_WIDGET = {
    _hid: '__preview_items_placeholder',
    type: 'fieldWidget',
    bundle: '',
    name: '_preview_placeholder',
    label: '',
    widgetType: '__preview_items_placeholder',
    configuration: {},
} as unknown as IFieldWidget;

function buildPreviewField(field: IField, widget: IFieldWidget | null | undefined, mode: FieldPreviewMode): IField {
    if (!widget) return field;
    const widgetField = mode === 'input' ? 'defaultInputWidget' : 'defaultDisplayWidget';
    const f = { ...field, [widgetField]: widget } as IField;

    // Field.tsx step 4 (line 146-159) overrides our chosen outer widget when
    // `field.fieldType === 'multiple' && !field.items.defaultInputWidget`.
    // Setting items.defaultInputWidget to a placeholder skips that branch
    // without changing how each item is rendered (the placeholder widgetType
    // isn't registered → step 3 falls through to default-by-type per item).
    if (isOfType<IFieldMultiple>(field, 'items') && field.fieldType === 'multiple') {
        const items = (field as IFieldMultiple).items;
        if (!items[widgetField]) {
            (f as IFieldMultiple).items = {
                ...items,
                [widgetField]: ITEMS_PLACEHOLDER_WIDGET,
            } as IField;
        }
    }

    return f;
}

function resolveDisplayWidget(field: IField, widget: IFieldWidget | null) {
    let component = fieldDisplayWidgets.FieldDefaultDefault as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const widgetPrefix = 'Field';
    const fieldType = capitalizeFirstLetter(field.fieldType);

    const defaultKey = widgetPrefix + fieldType + 'Default';
    if (Object.prototype.hasOwnProperty.call(fieldDisplayWidgets, defaultKey)) {
        component = (fieldDisplayWidgets as Record<string, typeof component>)[defaultKey];
    }

    const effectiveWidget = widget ?? (field.defaultDisplayWidget as IFieldWidget | undefined);
    if (effectiveWidget && effectiveWidget.widgetType) {
        const widgetTypeHid = getHid(effectiveWidget.widgetType);
        component = getDisplayWidgetById(widgetTypeHid) ?? getAppDisplayWidget(widgetTypeHid);
    }

    return component;
}

// ── Error Boundary ──────────────────────────────────────────────────

/**
 * Catches render errors thrown by the preview tree and shows a fallback —
 * but ALSO auto-retries on the next animation frame for transient errors
 * like MUI's "Node.removeChild: not a child" portal-cleanup race that
 * fires when a modal containing the same widget tree just closed.
 *
 * Hard errors (real bugs) survive the retry cap and stay in the fallback;
 * transient ones disappear after one frame.
 */
const TRANSIENT_RETRY_CAP = 2;

class PreviewErrorBoundary extends React.Component<
    { children: React.ReactNode; resetKey: string },
    { error: string | null; retries: number }
> {
    state = { error: null as string | null, retries: 0 };
    private retryTimer: number | null = null;

    static getDerivedStateFromError(error: Error) {
        return { error: error.message };
    }

    componentDidCatch() {
        // Schedule a retry on the next frame. The portal cleanup that races
        // unmount/remount completes synchronously on its own tick — by the
        // next frame the DOM is consistent and the remount succeeds.
        if (this.state.retries >= TRANSIENT_RETRY_CAP) return;
        if (this.retryTimer !== null) return;
        this.retryTimer = window.requestAnimationFrame(() => {
            this.retryTimer = null;
            this.setState((s) => ({ error: null, retries: s.retries + 1 }));
        });
    }

    componentDidUpdate(prevProps: { resetKey: string }) {
        if (prevProps.resetKey !== this.props.resetKey && (this.state.error || this.state.retries)) {
            // Caller-driven reset — switching widgets / fields counts as a
            // fresh start, so clear the retry counter too.
            this.setState({ error: null, retries: 0 });
        }
    }

    componentWillUnmount() {
        if (this.retryTimer !== null) {
            window.cancelAnimationFrame(this.retryTimer);
            this.retryTimer = null;
        }
    }

    render() {
        if (this.state.error) {
            return (
                <div className={styles.fallback}>
                    <Text variant="body2" color="muted">
                        Preview not available — {this.state.error}
                    </Text>
                </div>
            );
        }
        return this.props.children;
    }
}
