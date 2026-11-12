import type { FieldDesignMode, LabelPlacement } from 'herp-types';
import { FIELD_DESIGN_MODES, LABEL_PLACEMENTS } from 'herp-types';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

/**
 * @file The presentation cascade of a field in one React context: a single memoised
 * {@link FieldPresentation} object carrying the framing, the resolved label placement and whether
 * the row draws the label (what widgets read through {@link useFieldPresentation}), plus the
 * platform-internal cascade state (the nearest container label proposal and the framing of the
 * enclosing field). Hosts (Display, Form) open a `FieldPresentationBoundary` with their own
 * defaults, so nested hosts never inherit an outer host's presentation — except that a host (or
 * non-field slot content) without its own field design keeps the framing of the nearest enclosing
 * field; structural slots, placement mappings and wrappers (label proposal, and `compact` for a
 * `strip`) override only the keys they set through
 * `FieldPresentationProvider`; every field opens a `FieldPresentationScope` for its subtree. Each
 * component merges with the parent value, so the nearest ancestor wins per key. The resolver and the
 * one system default of the label axis live in herp-types (`resolveLabelPlacement`,
 * `DEFAULT_LABEL_PLACEMENT`).
 */

/** The framing a field gets when neither a placement, a slot nor its host sets one. */
export const DEFAULT_FIELD_DESIGN: FieldDesignMode = 'boxWhenLabeled';

/** What the presentation cascade hands to the current subtree. */
export interface FieldPresentation {
    /** Effective field-design (box) mode of the current field. Opened by the host boundary,
     *  overridden by a structural slot or placement, and set by `FieldDisplay` (which reads the
     *  per-placement override from its display config) for nested fields — so the framing honours
     *  the per-view / per-display / per-slot setting without threading a prop through every widget.
     *  Render contexts without any setting fall back to {@link DEFAULT_FIELD_DESIGN}. */
    fieldDesign: FieldDesignMode;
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
    /** Platform-internal cascade state: the framing of the nearest enclosing field, or
     *  {@link DEFAULT_FIELD_DESIGN} outside any field. Only a field scope sets it (no host, slot or
     *  placement does), so a boundary without a field design of its own falls back to it: content
     *  rendered inside a field keeps that field's framing. Widgets read `fieldDesign` instead. */
    enclosingFieldDesign: FieldDesignMode;
    /** The fields sit in a compact container (a `strip` wrapper): inputs render small and without
     *  their description. Set by the container, kept for nested fields, reset by a host boundary. */
    compact: boolean;
}

const DEFAULT_FIELD_PRESENTATION: FieldPresentation = {
    fieldDesign: DEFAULT_FIELD_DESIGN,
    labelPlacement: undefined,
    externalLabel: false,
    labelProposal: undefined,
    enclosingFieldDesign: DEFAULT_FIELD_DESIGN,
    compact: false,
};

const FieldPresentationContext = createContext<FieldPresentation>(DEFAULT_FIELD_PRESENTATION);

/** The field presentation of the current subtree — the one hook widgets read framing and label
 *  placement through. */
export function useFieldPresentation(): FieldPresentation {
    return useContext(FieldPresentationContext);
}

/** Narrows a loosely typed configuration value to a field-design mode. */
export function toFieldDesign(value: unknown): FieldDesignMode | undefined {
    return (FIELD_DESIGN_MODES as readonly unknown[]).includes(value) ? value as FieldDesignMode : undefined;
}

/** Narrows a loosely typed configuration value to a label placement. */
export function toLabelPlacement(value: unknown): LabelPlacement | undefined {
    return (LABEL_PLACEMENTS as readonly unknown[]).includes(value) ? value as LabelPlacement : undefined;
}

interface FieldPresentationProviderProps {
    fieldDesign?: FieldDesignMode | null;
    /** The label placement PROPOSAL for the fields inside. */
    labelPlacement?: LabelPlacement | null;
    /** Marks the fields inside as compact (a `strip` wrapper); unset keeps the enclosing value. */
    compact?: boolean;
    children: ReactNode;
}

/** Partial override: sets only the keys that are given (structural slot, placement mapping), the
 *  field design and the label proposal; unset keys (null / undefined) keep flowing from the
 *  enclosing container. */
export function FieldPresentationProvider({ fieldDesign, labelPlacement, compact, children }: FieldPresentationProviderProps) {
    const parent = useFieldPresentation();
    const value = useMemo<FieldPresentation>(() => ({
        ...parent,
        fieldDesign: fieldDesign || parent.fieldDesign,
        labelProposal: labelPlacement || parent.labelProposal,
        compact: compact ?? parent.compact,
    }), [parent, fieldDesign, labelPlacement, compact]);
    return <FieldPresentationContext.Provider value={value}>{children}</FieldPresentationContext.Provider>;
}

interface FieldPresentationBoundaryProps {
    fieldDesign?: FieldDesignMode;
    labelPlacement?: LabelPlacement;
    children: ReactNode;
}

/** Host boundary: resets both axes to the host's own value (the field design, else the framing of
 *  the nearest enclosing field; the label proposal as given, possibly undefined) and clears the
 *  per-field keys (resolved placement, external label), so no enclosing host's defaults, slot or
 *  placement settings leak into this host's fields. Without props (around non-field slot content)
 *  the label axis resets to the system default and the framing to the enclosing field's. */
export function FieldPresentationBoundary({ fieldDesign, labelPlacement, children }: FieldPresentationBoundaryProps) {
    // Only the enclosing framing flows in, so an ancestor change to a key the boundary resets
    // anyway does not hand the host's fields a new value.
    const enclosing = useFieldPresentation().enclosingFieldDesign;
    const value = useMemo<FieldPresentation>(() => ({
        fieldDesign: fieldDesign ?? enclosing,
        labelPlacement: undefined,
        externalLabel: false,
        labelProposal: labelPlacement,
        enclosingFieldDesign: enclosing,
        compact: false,
    }), [enclosing, fieldDesign, labelPlacement]);
    return <FieldPresentationContext.Provider value={value}>{children}</FieldPresentationContext.Provider>;
}

interface FieldPresentationScopeProps {
    /** The field's framing; also becomes the enclosing framing for hosts and content nested inside
     *  the field. Omitted = both keep flowing from the container. */
    fieldDesign?: FieldDesignMode;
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
export function FieldPresentationScope({ fieldDesign, labelPlacement, externalLabel, keepLabelProposal = false, children }: FieldPresentationScopeProps) {
    const parent = useFieldPresentation();
    const value = useMemo<FieldPresentation>(() => ({
        fieldDesign: fieldDesign ?? parent.fieldDesign,
        labelPlacement,
        externalLabel: externalLabel ?? parent.externalLabel,
        labelProposal: keepLabelProposal ? parent.labelProposal : undefined,
        enclosingFieldDesign: fieldDesign ?? parent.enclosingFieldDesign,
        compact: parent.compact,
    }), [parent, fieldDesign, labelPlacement, externalLabel, keepLabelProposal]);
    return <FieldPresentationContext.Provider value={value}>{children}</FieldPresentationContext.Provider>;
}
