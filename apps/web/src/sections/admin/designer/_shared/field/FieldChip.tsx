import type { IField, IFieldWidget } from 'herp-types';
import { Text } from "herp-ui";
import { Box, Chip, Tooltip } from '@mui/material';
import WebIcon from '@mui/icons-material/Web';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useResolvedField, useResolvedWidget, extractWidgetHid } from './useResolved';
import { useLayoutDesignerDispatch } from '../../layouts/LayoutDesignerContext';
import { useSelection } from '../SelectionContext';
import { PreviewSlot } from './FieldPreview';
import {
    placedElementKind,
    placedEmbeddedHid,
    placedFieldHid,
    placedReferenceHid,
    type EmbeddedLayout,
    type PlacedField,
} from '../layout/placedField';
import { useDesignerMode } from '../state/designerMode.atom';
import useConfiguration from '../../../../../utils/useConfiguration';
import { STANDALONE_ELEMENTS, isStandaloneKind } from '../layout/standaloneElements';
import { DiagnosticBoundary } from './DiagnosticBoundary';
import { TranslationProvider } from '../../../../../components/translation/Translation';
import u from "../../../../../ui/layout/utils.module.css";

/**
 * Canvas rendering of a placed Block-variant element. Acts as a dispatcher
 * over `slot.element`'s variant key:
 *   - `field`           → `<FieldVariantChip>` (with the field-fetch + widget
 *                          resolution machinery).
 *   - `embeddedLayout`  → labelled info card.
 *   - `text`/`display`/`view` → runtime renderer with empty-state placeholder.
 *
 * Each branch is its own component so React's rules-of-hooks stay satisfied —
 * hooks below the dispatch only run when the matching variant is active.
 *
 * Selection contract:
 *   - `field` / `embeddedLayout` populate `selection.fieldHid` (existing
 *     contract; FieldEdit / future EmbeddedEdit consume it).
 *   - `text` / `display` / `view` populate only `selection.placementId` — the
 *     non-reference hids would otherwise route into FieldEdit and trigger a
 *     `/fields/<hid>` fetch that 500s for non-field hid prefixes.
 */
export function FieldChip({
    placement, field: loadedField, embedded,
    structureMode = false, previewValue,
}: {
    placement: PlacedField;
    field?: IField;
    embedded?: EmbeddedLayout;
    structureMode?: boolean;
    previewValue?: unknown;
}) {
    const { selection, setSelection } = useSelection();
    const layoutDispatch = useLayoutDesignerDispatch();
    const kind = placedElementKind(placement);
    const referenceHid = placedReferenceHid(placement);
    const usesFieldHidSelection = kind === 'field' || kind === 'embeddedLayout';
    const isSelected = usesFieldHidSelection
        ? selection.fieldHid === referenceHid
        : selection.placementId === placement.id && !selection.fieldHid;

    const selectPlacement = () => {
        layoutDispatch({ type: 'DESELECT' });
        setSelection({
            ...(usesFieldHidSelection && referenceHid ? { fieldHid: referenceHid } : {}),
            placementId: placement.id,
        });
    };

    let inner: React.ReactNode = null;
    if (kind === 'embeddedLayout') {
        const embeddedHid = placedEmbeddedHid(placement);
        inner = (
            <Box
                onClick={(e) => { e.stopPropagation(); selectPlacement(); }}
                sx={{
                    p: 1, borderRadius: 1, cursor: 'pointer', border: '1px solid',
                    borderColor: isSelected ? 'primary.main' : 'divider',
                    bgcolor: isSelected ? 'action.selected' : 'background.paper',
                    display: 'flex', alignItems: 'center', gap: 1,
                    '&:hover': { borderColor: 'primary.light', bgcolor: 'action.hover' },
                    transition: 'all 0.15s ease',
                }}
            >
                <WebIcon sx={{ fontSize: 18, color: 'info.main' }} />
                <Text className={u.grow} variant="body2" color="primary">
                    {embedded?.label ?? placement.label ?? embeddedHid ?? ''}
                </Text>
                <Text variant="caption" color="disabled">embedded</Text>
            </Box>
        );
    } else if (isStandaloneKind(kind)) {
        inner = (
            <StandaloneVariantChip
                placement={placement}
                kind={kind}
                isSelected={isSelected}
                onClick={selectPlacement}
            />
        );
    } else if (kind === 'field') {
        inner = (
            <FieldVariantChip
                placement={placement}
                loadedField={loadedField}
                structureMode={structureMode}
                previewValue={previewValue}
                isSelected={isSelected}
                onClick={selectPlacement}
            />
        );
    } else {
        // Unknown / empty variant — drop silently.
        return null;
    }

    // Conditional-visibility affordance: a placement gated by an inline
    // condition is still shown in the designer canvas (for editing), so flag it
    // — otherwise a hidden-in-preview element looks like a bug.
    if (!placement.condition?.filter) return <>{inner}</>;
    return (
        <Box sx={{ position: 'relative' }}>
            {inner}
            <Tooltip title="Conditional visibility" placement="top" arrow>
                <VisibilityOutlinedIcon
                    sx={{
                        position: 'absolute', top: 2, right: 2, fontSize: 13,
                        color: 'warning.main', bgcolor: 'background.paper',
                        borderRadius: '50%', p: '1px', pointerEvents: 'none',
                    }}
                />
            </Tooltip>
        </Box>
    );
}

/** Field-variant render path. Owns the field-fetch + widget-resolve hooks so
 *  they only run when the placement actually targets a field. */
function FieldVariantChip({
    placement, loadedField, structureMode, previewValue, isSelected, onClick,
}: {
    placement: PlacedField;
    loadedField?: IField;
    structureMode: boolean;
    previewValue: unknown;
    isSelected: boolean;
    onClick: () => void;
}) {
    const designerMode = useDesignerMode();
    const mode: 'input' | 'display' = designerMode === 'display' ? 'display' : 'input';
    const fieldHid = placedFieldHid(placement);

    // Cross-entity reuse path: when a field is dropped from the advanced
    // palette and belongs to a different entity, the host's `fieldsByHid`
    // (built from the current `form.entity.fields`) has no entry for it
    // until the entity-update lands AND a save+reload happens. Fetch the
    // field directly when no `loadedField` was provided. Skipped for
    // tempHids / sim-hids — those only exist in DesignerSave and
    // `useResolvedField` resolves them via the change-set anyway.
    const shouldFetchField = !loadedField
        && !!fieldHid
        && !fieldHid.startsWith('__tmp_')
        && !fieldHid.startsWith('__sim_');
    const fetchedField = useConfiguration<IField>(
        shouldFetchField && fieldHid ? `/fields/${fieldHid}` : undefined,
    );
    const loadedFallback = loadedField ?? fetchedField.data ?? undefined;

    const fieldRaw = useResolvedField(fieldHid ?? '', loadedFallback);

    // Resolve the widget for the current mode. Priority: per-placement
    // override (`placement.widget`) > field's own default. The hid reference
    // may live in a parallel `inputWidget`/`displayWidget` ChangeOp; inline
    // the embedded shape so `<FieldPreview>` can render the right widget.
    const widgetField: keyof IField = mode === 'input'
        ? 'defaultInputWidget'
        : 'defaultDisplayWidget';
    const widgetHidFromField = useMemo(
        () => extractWidgetHid(fieldRaw?.[widgetField]),
        [fieldRaw, widgetField],
    );
    const placementWidgetHid = placement.widget && String(placement.widget) ? String(placement.widget) : undefined;
    const effectiveWidgetHid = placementWidgetHid ?? widgetHidFromField;
    const embeddedWidget = useMemo<IFieldWidget | undefined>(() => {
        // Only fall back to the field's embedded widget when no placement
        // override is active — otherwise we'd seed the resolver with the
        // wrong widget data and the override would never bind.
        if (placementWidgetHid) return undefined;
        const w = fieldRaw?.[widgetField];
        if (w && typeof w === 'object' && 'widgetType' in w) return w as IFieldWidget;
        return undefined;
    }, [fieldRaw, widgetField, placementWidgetHid]);
    const resolvedWidget = useResolvedWidget(effectiveWidgetHid ?? '', mode, embeddedWidget);

    const field = useMemo<IField | undefined>(() => {
        if (!fieldRaw) return undefined;
        if (!resolvedWidget) return fieldRaw;
        return { ...fieldRaw, [widgetField]: resolvedWidget } as IField;
    }, [fieldRaw, resolvedWidget, widgetField]);

    if (!field) {
        return (
            <Box sx={{ p: 1, color: 'text.secondary', fontStyle: 'italic', fontSize: 13 }}>
                Field {fieldHid ?? '(no reference)'} not found in entity.
            </Box>
        );
    }

    return (
        <Box
            onClick={(e) => { e.stopPropagation(); onClick(); }}
            sx={{
                p: 1,
                borderRadius: 1,
                cursor: 'pointer',
                border: '1px solid',
                borderColor: isSelected ? 'primary.main' : 'transparent',
                bgcolor: isSelected ? 'action.selected' : 'transparent',
                '&:hover': { borderColor: isSelected ? 'primary.main' : 'divider', bgcolor: 'action.hover' },
                transition: 'all 0.15s ease',
            }}
        >
            {structureMode ? (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 0.5 }}>
                    <Text variant="body2" color="muted">
                        {field.label ?? field.name}
                        <Box component="span" sx={{ color: 'text.disabled', ml: 0.5 }}>
                            · {field.name}
                        </Box>
                    </Text>
                    <Chip size="small" label={field.fieldType} sx={{ height: 18, fontSize: 10 }} />
                </Box>
            ) : (
                /* `<PreviewSlot>` instead of `<FieldPreview>` directly: the
                   canvas survives heavy re-render cascades (e.g. closing the
                   layout-design modal) — MUI Autocompletes / Poppers portal
                   into document.body, and a synchronous unmount + remount in
                   the same tick races the portal cleanup. Slot key includes
                   placement.id so multiple placements of the same field each
                   get their own remount cycle. */
                <PreviewSlot
                    slotKey={`canvas::${fieldHid ?? placement.id}::${mode}`}
                    field={field}
                    mode={mode}
                    widget={resolvedWidget ?? undefined}
                    initialValue={previewValue}
                />
            )}
        </Box>
    );
}

/** Render path for `text` / `display` / `view`. Renders the runtime component
 *  inline, with a placeholder card for empty (unconfigured) placements.
 *
 *  Toggles between "empty placeholder" and "live renderer" go through a
 *  two-phase RAF defer (`stableInner`): when isEmpty flips, we first render
 *  an empty Box, then on the next animation frame render the new content.
 *  Without this, transitions like clearing `display.contentId` would unmount
 *  the LayoutDisplay's Form + MUI Autocompletes + Lexical pill editors all
 *  in one commit; the portal cleanups race with the surrounding DOM
 *  mutations and React throws `Node.removeChild: not a child`. Same trick
 *  PreviewSlot uses for the field-variant chip. */
function StandaloneVariantChip({
    placement, kind, isSelected, onClick,
}: {
    placement: PlacedField;
    kind: string;
    isSelected: boolean;
    onClick: () => void;
}) {
    // Per-kind specifics (placeholder / configured-check / canvas preview) come
    // from the central standalone-element registry; this component owns only the
    // shared canvas chrome (selection box + two-phase mount).
    const def = STANDALONE_ELEMENTS.find((e) => e.kind === kind);
    const isEmpty = !def || !def.isConfigured(placement.element);
    const inner = (
        <Box sx={{ p: 1, color: 'text.secondary', fontStyle: 'italic', fontSize: 13 }}>
            {def?.placeholder ?? 'Element'}
        </Box>
    );
    const live = isEmpty || !def
        ? null
        : (
            <DiagnosticBoundary label={`StandaloneChip:${kind}:${placement.id}`}>
                {/* Translation OFF in the designer canvas: previewing a placed
                 *  element must show the raw authored strings, and — crucially —
                 *  keep the `t()` calls in embedded view/display labels from
                 *  collecting into untranslated on every keystroke. */}
                <TranslationProvider enabled={false}>
                    {def.renderCanvas(placement.element)}
                </TranslationProvider>
            </DiagnosticBoundary>
        );
    const stableInner = useTwoPhaseMount(isEmpty ? 'empty' : 'live', isEmpty ? inner : live ?? inner);
    return (
        <Box
            onClick={(e) => { e.stopPropagation(); onClick(); }}
            sx={{
                p: 1, borderRadius: 1, cursor: 'pointer', border: '1px solid',
                borderColor: isSelected ? 'primary.main' : isEmpty ? 'divider' : 'transparent',
                bgcolor: isSelected ? 'action.selected' : 'transparent',
                '&:hover': { borderColor: isSelected ? 'primary.main' : 'divider', bgcolor: 'action.hover' },
                transition: 'all 0.15s ease',
            }}
        >
            {stableInner}
        </Box>
    );
}

/**
 * Three-phase deferred mount. When `key` changes, the old subtree stays
 * rendered through the synchronous prop-change render commit; only in a
 * follow-up commit (state-driven, triggered by `useEffect`) does it
 * unmount, into a transient empty placeholder; finally, after one
 * animation frame, the new node mounts.
 *
 * Why three phases:
 *   - Render 1 (prop changes): keep showing the old node. This commit
 *     mutates ONLY the parent's other concerns (e.g. settings-sidebar
 *     Form state). The heavy subtree (LayoutDisplay → Display → Form →
 *     Lexical / MUI portals) stays in DOM.
 *   - Render 2 (useEffect → setPhase('transit')): swap in `<Box/>`. The
 *     heavy subtree unmounts here, alone in its commit cycle — no racing
 *     with the settings-form portal cleanups.
 *   - Render 3 (RAF → setPhase('stable') + new key): mount the new node.
 *
 * This is the same staging PreviewSlot uses for field chips. Without all
 * three phases, the unmount races with concurrent commits and React
 * throws `Node.removeChild: not a child`.
 */
function useTwoPhaseMount(key: string, node: React.ReactNode): React.ReactNode {
    const [phase, setPhase] = useState<'stable' | 'transit'>('stable');
    const [committedKey, setCommittedKey] = useState(key);
    const lastNodeRef = useRef(node);
    if (phase === 'stable' && key === committedKey) {
        lastNodeRef.current = node;
    }
    useEffect(() => {
        if (phase === 'stable' && key === committedKey) return;
        if (phase === 'stable' && key !== committedKey) {
            setPhase('transit');
            return;
        }
        const raf = requestAnimationFrame(() => {
            setCommittedKey(key);
            setPhase('stable');
        });
        return () => cancelAnimationFrame(raf);
    }, [phase, key, committedKey]);

    if (phase === 'transit') return <Box sx={{ minHeight: 32 }} />;
    return lastNodeRef.current;
}
