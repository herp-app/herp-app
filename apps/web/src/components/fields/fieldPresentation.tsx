import type { LabelPlacement } from 'herp-types';
import { LABEL_PLACEMENTS } from 'herp-types';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

/**
 * @file The presentation cascade of a field in one React context: a single memoised
 * {@link FieldPresentation} object carrying the resolved label placement and whether the row draws
 * the label (what widgets read through {@link useFieldPresentation}), plus the platform-internal
 * cascade state (the nearest container label proposal). Hosts (Display, Form) open a
 * `FieldPresentationBoundary` with their own defaults, so nested hosts never inherit an outer
 * host's presentation; structural slots, placement mappings and wrappers (label proposal, and
 * `compact` for a `strip`) override only the keys they set through
 * `FieldPresentationProvider`; every field opens a `FieldPresentationScope` for its subtree. Each
 * component merges with the parent value, so the nearest ancestor wins per key. The resolver
 * lives in herp-core (`resolveLabelPlacement`), the one system default of the label axis in
 * herp-types (`DEFAULT_LABEL_PLACEMENT`).
 */

/** What the presentation cascade hands to the current subtree. */
export interface FieldPresentation {
    /** Resolved label placement of THIS field (set by `FieldDisplay` / the form `Field`, read by
     *  `FieldDisplayLabel` and input widgets); undefined outside a field. */
    labelPlacement?: LabelPlacement;
    /** Input widgets: the row draws the label; the widget hides its own (keeps it for assistive
     *  technology only where the row cannot label the control). */
    externalLabel: boolean;
    /** Platform-internal cascade state: the nearest container proposal for the label placement;
     *  undefined = no proposal (the resolver falls back to `DEFAULT_LABEL_PLACEMENT` from
     *  herp-types). Every field resets it for its subtree, so nested items and sub-fields never
     *  inherit their parent's placement. Widgets read `labelPlacement` instead. */
    labelProposal?: LabelPlacement;
    /** The fields sit in a compact container (a `strip` wrapper): inputs render small and without
     *  their description. Set by the container, kept for nested fields, reset by a host boundary. */
    compact: boolean;
}

const DEFAULT_FIELD_PRESENTATION: FieldPresentation = {
    labelPlacement: undefined,
    externalLabel: false,
    labelProposal: undefined,
    compact: false,
};

const FieldPresentationContext = createContext<FieldPresentation>(DEFAULT_FIELD_PRESENTATION);

/** The field presentation of the current subtree — the one hook widgets read the label placement
 *  through. */
export function useFieldPresentation(): FieldPresentation {
    return useContext(FieldPresentationContext);
}

/** Narrows a loosely typed configuration value to a label placement. */
export function toLabelPlacement(value: unknown): LabelPlacement | undefined {
    return (LABEL_PLACEMENTS as readonly unknown[]).includes(value) ? value as LabelPlacement : undefined;
}

interface FieldPresentationProviderProps {
    /** The label placement PROPOSAL for the fields inside. */
    labelPlacement?: LabelPlacement | null;
    /** Marks the fields inside as compact (a `strip` wrapper); unset keeps the enclosing value. */
    compact?: boolean;
    children: ReactNode;
}

/** Partial override: sets only the keys that are given (structural slot, placement mapping), the
 *  label proposal and `compact`; unset keys (null / undefined) keep flowing from the enclosing
 *  container. */
export function FieldPresentationProvider({ labelPlacement, compact, children }: FieldPresentationProviderProps) {
    const parent = useFieldPresentation();
    const value = useMemo<FieldPresentation>(() => ({
        ...parent,
        labelProposal: labelPlacement || parent.labelProposal,
        compact: compact ?? parent.compact,
    }), [parent, labelPlacement, compact]);
    return <FieldPresentationContext.Provider value={value}>{children}</FieldPresentationContext.Provider>;
}

interface FieldPresentationBoundaryProps {
    labelPlacement?: LabelPlacement;
    children: ReactNode;
}

/** Host boundary: resets the label proposal to the host's own value (possibly undefined) and clears
 *  the per-field keys (resolved placement, external label, compact), so no enclosing host's
 *  defaults, slot or placement settings leak into this host's fields. Without props (around
 *  non-field slot content) the label axis resets to the system default. */
export function FieldPresentationBoundary({ labelPlacement, children }: FieldPresentationBoundaryProps) {
    const value = useMemo<FieldPresentation>(() => ({
        labelPlacement: undefined,
        externalLabel: false,
        labelProposal: labelPlacement,
        compact: false,
    }), [labelPlacement]);
    return <FieldPresentationContext.Provider value={value}>{children}</FieldPresentationContext.Provider>;
}

interface FieldPresentationScopeProps {
    /** The field's resolved label placement. */
    labelPlacement: LabelPlacement | undefined;
    /** Whether the row draws the label. Omitted = keep the enclosing value. */
    externalLabel?: boolean;
    /** Keep the container's label proposal instead of resetting it — for a widget refining the
     *  resolved placement of the field it renders, which opens no nested field. */
    keepLabelProposal?: boolean;
    children: ReactNode;
}

/** Per-field scope (`FieldDisplay`, the form `Field`): provides the field's resolved presentation to
 *  its widget and resets the label proposal, so nested items and sub-fields never inherit this
 *  field's placement. */
export function FieldPresentationScope({ labelPlacement, externalLabel, keepLabelProposal = false, children }: FieldPresentationScopeProps) {
    const parent = useFieldPresentation();
    const value = useMemo<FieldPresentation>(() => ({
        labelPlacement,
        externalLabel: externalLabel ?? parent.externalLabel,
        labelProposal: keepLabelProposal ? parent.labelProposal : undefined,
        compact: parent.compact,
    }), [parent, labelPlacement, externalLabel, keepLabelProposal]);
    return <FieldPresentationContext.Provider value={value}>{children}</FieldPresentationContext.Provider>;
}
