import type { DisplayLabelMode, FieldDesignMode, FieldDisplayVariant, IField, IFieldsDisplayDefaultConfiguration, IValues } from 'herp-types';
import { resolveLabelPlacement } from 'herp-types/utils';
import { Box, Typography } from '@mui/material';
import { createContext, useContext, type ReactNode } from 'react';
import T from '../../translation/Translation';
import { useFieldPresentation } from '../fieldPresentation';
import { FieldLabelRow } from '../FieldLabelRow';
import styles from './FieldDisplayLabel.module.css';

/**
 * @file The label and framing wrapper every display widget renders its value in: resolves the
 * label mode, frames the value by the field design (`useFieldPresentation().fieldDesign`: box, none, box when
 * labelled, key-facts cell) and places the label by the field's resolved label placement (on top,
 * or in a left label column via `FieldLabelRow`).
 */

/** When true, the current subtree is a data view (e.g. a table) where column
 *  headers already carry the field labels — `FieldDisplayLabel` forces the label
 *  off, overriding the widget's own `displayLabel`. The box framing is
 *  unaffected (that stays on the orthogonal field design of `useFieldPresentation`). */
export const DataViewContext = createContext<boolean>(false);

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
    fieldDesign?: FieldDesignMode;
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
    // The field's resolved label placement (FieldDisplay provides it); without a FieldDisplay
    // around (designer chips) the nearest container proposal decides.
    const { fieldDesign, labelPlacement: resolvedPlacement, labelProposal: proposal } = useFieldPresentation();
    const placement = resolvedPlacement ?? resolveLabelPlacement({ proposal });
    // Data views (table) render values in a grid whose column headers already
    // carry the labels — force the label off, overriding the widget's own mode.
    const dataView = useContext(DataViewContext);
    const effectiveMode: DisplayLabelMode = dataView ? 'disable' : mode;

    const showLabel = effectiveMode !== 'disable'
        && (effectiveMode === 'above' || effectiveMode === 'inline' || hasValue);
    const inline = effectiveMode === 'inline' || effectiveMode === 'inlineHide';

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

    // Key-facts cell: a small secondary label on top, one ellipsised value line. Strip
    // wrappers draw the dividers between cells (`data-fact-cell`).
    if (fieldDesign === 'fact') {
        return (
            <div className={styles.factCell} data-fact-cell="">
                {showLabel && <div className={styles.factLabel}><T>{field.label}</T></div>}
                <div className={styles.factValue}>{children}</div>
            </div>
        );
    }

    // Block layout. The field-design frames the value:
    //   - 'box'            → always a filled box;
    //   - 'none'           → never a box;
    //   - 'boxWhenLabeled' → a box only when a label is shown (the default).
    // The box has the same rounded corners as an input, but NO border and a
    // subtle fill, so a read-only display reads clearly as not-an-input.
    const showBox = fieldDesign === 'box' || (fieldDesign === 'boxWhenLabeled' && showLabel);

    // The label, when shown, sits as a small caption above the value.
    const labelCaption = showLabel ? (
        <Typography
            variant="caption"
            component="div"
            sx={{ color: 'text.secondary', fontWeight: 600, lineHeight: 1.4 }}
        >
            <T>{field.label}</T>
        </Typography>
    ) : null;

    // Label on the left: the row draws the label column; the frame applies to the value cell only.
    if (placement === 'left' && showLabel) {
        return (
            <FieldLabelRow label={<T>{field.label}</T>}>
                {showBox ? <div className={styles.valueBox}>{children}</div> : children}
            </FieldLabelRow>
        );
    }

    // Boxed display: the input-like vertical margin (16px/8px) only applies
    // here — it gives stacked boxes breathing room without bloating box-less
    // widgets (e.g. table cells).
    if (showBox) {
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

    // No box. Without a label, emit just the bare value (tight for dense
    // contexts like table cells / nested items). With a label, keep a light
    // block wrapper so the caption sits above the value.
    if (!showLabel) {
        return <>{children}</>;
    }
    return (
        <Box>
            {labelCaption}
            {children}
        </Box>
    );
}
