import type { DisplayLabelMode, FieldDisplayVariant, IField, IFieldsDisplayDefaultConfiguration, IValues } from 'herp-types';
import { Box, Typography } from '@mui/material';
import { createContext, useContext, type ReactNode } from 'react';
import T from '../../translation/Translation';

/** Whether the boxed display wrapper is active for the current widget. Provided
 *  by the renderers (`FieldDisplay` runtime, `FieldPreviewDisplayDirect`
 *  designer) which resolve `displayBox` from the widget/display config; consumed
 *  by `FieldDisplayLabel` so the box honours the per-widget / per-display
 *  setting without threading a prop through every display widget. */
export const DisplayBoxContext = createContext<boolean>(true);

/** Cascade: widget-config → display-level → `true`. Only an explicit `false`
 *  opts out of the boxed wrapper. */
export function resolveDisplayBox(
    widget: { configuration?: Record<string, unknown> } | undefined,
    display: Record<string, unknown> | undefined,
): boolean {
    const fromWidget = widget?.configuration?.displayBox as boolean | undefined;
    const fromDisplay = display?.displayBox as boolean | undefined;
    return fromWidget ?? fromDisplay ?? true;
}

/**
 * Shared label/variant wrapper used by every display widget. Resolves the
 * effective `displayLabel` mode by walking widget-config → display-cascade →
 * `'above'` default, then renders the field's label according to the mode:
 *
 *   - `disable`       — never show the label.
 *   - `above`         — always show the label as a caption above the value.
 *   - `aboveHide`     — show the label above only when a value is present.
 *   - `inline`        — always show the label inline (`<strong>Label:</strong> value`).
 *   - `inlineHide`    — show the label inline only when a value is present.
 *
 * For `*Hide` modes with an empty value, only the LABEL is hidden — the
 * widget's body still renders. Each widget decides what it shows for an
 * empty value (a placeholder, an empty box, or nothing).
 *
 * `inlineVariant`: when set in inline modes, the wrapper renders the label
 * AND children inside a single `<Typography variant={inlineVariant}>` so the
 * widget's text-styling applies to both. Block modes always render the label
 * as a small caption; the widget's own typography styles the body below.
 */
export type { DisplayLabelMode } from 'herp-types';

export interface BaseDisplayConfig extends IValues {
    displayLabel?: DisplayLabelMode;
    displayBox?: boolean;
    variant?: FieldDisplayVariant;
}

/** Cascade: widget-level → display-level → 'above'. Accepts a loosely-typed
 *  widget (just `{ configuration?: { displayLabel? } }`) so widgets that
 *  don't bother declaring a full config type can still call in. */
export function resolveDisplayLabel(
    widget: { configuration?: { displayLabel?: DisplayLabelMode } } | undefined,
    display: IFieldsDisplayDefaultConfiguration | undefined,
): DisplayLabelMode {
    return widget?.configuration?.displayLabel
        ?? display?.displayLabel
        ?? 'above';
}

interface FieldDisplayLabelProps {
    field: IField;
    /** Whether the field currently has a renderable value — controls the
     *  visibility of the label in `aboveHide` / `inlineHide` modes. */
    hasValue: boolean;
    /** Effective label mode (already resolved via `resolveDisplayLabel`).
     *  Defaults to `'above'` for safety. */
    mode?: DisplayLabelMode;
    /** When set, inline modes wrap label + children inside a Typography of
     *  this variant so the widget's text styling cascades to the label. */
    inlineVariant?: FieldDisplayVariant;
    children: ReactNode;
}

export function FieldDisplayLabel({
    field, hasValue, mode = 'above', inlineVariant, children,
}: FieldDisplayLabelProps) {
    const showLabel = mode !== 'disable'
        && (mode === 'above' || mode === 'inline' || hasValue);
    const inline = mode === 'inline' || mode === 'inlineHide';
    const box = useContext(DisplayBoxContext);

    if (inline) {
        const labelPart = showLabel ? <strong><T>{field.label}</T>: </strong> : null;
        // When the host widget passes a Typography variant, wrap both label
        // and children in one Typography so the same style applies. Without a
        // variant, fall back to a transparent span so widgets that render
        // complex JSX (lists, tables) still nest cleanly.
        const inlineVariantSafe: FieldDisplayVariant = inlineVariant ?? 'body1';
        if (inlineVariant) {
            return (
                <Typography variant={inlineVariantSafe === 'default' ? 'body1' : inlineVariantSafe} component="span">
                    {labelPart}
                    {children}
                </Typography>
            );
        }
        return (
            <Box component="span">
                {labelPart}
                {children}
            </Box>
        );
    }

    // Block layout. When the label is shown, render a "display box": the same
    // rounded corners as an input, but with NO border and a subtle fill instead
    // — so a read-only display reads clearly as not-an-input, while giving the
    // page the same tidy, boxed structure as a form. Label on top, value below,
    // matching an input field's spacing. Without a label (e.g. nested items
    // whose label is disabled) the bare value renders — no nested boxes.
    if (!showLabel) {
        return <Box>{children}</Box>;
    }

    const labelCaption = (
        <Typography
            variant="caption"
            component="div"
            sx={{ color: 'text.secondary', fontWeight: 600, lineHeight: 1.4 }}
        >
            <T>{field.label}</T>
        </Typography>
    );

    // Opt-out (`displayBox: false`): label above the value, no box — and no
    // box margins either, so it stays compact in dense contexts like tables.
    if (!box) {
        return (
            <Box>
                {labelCaption}
                {children}
            </Box>
        );
    }

    // Boxed display: same rounded corners as an input, but no border + a subtle
    // fill, so a read-only display reads clearly as not-an-input. The
    // input-like vertical margin (`margin="normal"`: 16px/8px) only applies
    // here — it gives stacked boxes breathing room without bloating box-less
    // widgets (e.g. table cells).
    return (
        <Box
            sx={{
                bgcolor: 'action.hover',
                borderRadius: 1,
                px: 1.5,
                py: 1,
                mt: 2,
                mb: 1,
            }}
        >
            {labelCaption}
            {children}
        </Box>
    );
}
