import type { HerpId, ILayoutConfiguration, ILayoutRegion, ILayoutSlotMapping, ILayoutTabsData, LayoutField, LayoutSlotElementVariantKey } from 'herp-types';
import React, { useCallback, useMemo, useState } from 'react';
import { useAtomValue } from 'jotai';
import { FieldRowList } from 'herp-ui';
import { containerSlotKey, containerSlotsOf, isContainerKind, layoutChildRegions, resolvePlacementSlots } from 'herp-types/utils';
import LayoutRegion from './LayoutRegion';
import LayoutEmbedded from '../layout/LayoutEmbedded';
import LayoutText from './LayoutText';
import LayoutDisplay from './LayoutDisplay';
import LayoutView from './LayoutView';
import LayoutBadge from './LayoutBadge';
import LayoutMessage from './LayoutMessage';
import LayoutTimeline from '../timeline/LayoutTimeline';
import LayoutVersions from '../versions/LayoutVersions';
import LayoutUsages from '../usages/LayoutUsages';
import LayoutWorkflowActions from '../workflowActions/LayoutWorkflowActions';
import LayoutFieldset from './LayoutFieldset';
import LayoutTabs from './LayoutTabs';
import { getHid } from '../../utils/helper';
import { getSlotElementKind } from './elementUtils';
import HtmlComment from '../../utils/HtmlComment';
import { useLayoutVisibility, LayoutVisibilityProvider, type LayoutVisibilityApi } from './LayoutVisibility';
import { FieldPresentationBoundary, FieldPresentationProvider } from '../fields/fieldPresentation';
import { showEmptyFieldsAtom } from '../../app/AppContext';
import LayoutEmptyFieldReporter from './LayoutEmptyFieldReporter';
import { LayoutSlotStateContext } from './LayoutSlotState';
import { LayoutPageAreaScope, pageAreaPlacement } from './LayoutPageArea';
import LayoutSidebarRail from './LayoutSidebarRail';
import { LayoutEmptyContent } from './LayoutEmptyContent';
import { PageAreaTargetProvider, usePageAreaTargets, type PageAreaTargets, type RailPage } from '../../ui/section/PageAreaTargetContext';
import type { PageAreaPlacement } from '../filter/contextFilterFields';
import WidgetDebugFrame, { widgetDebugEnabled, widgetDebugLabel } from './WidgetDebugFrame';

/**
 * @file Layout dispatcher: maps a host's layout configuration (layout tree + slot mappings) onto
 * the layout renderer, resolving each slot mapping to its element renderer (fields with their
 * per-placement widget — the read widget `displayWidget` first on display hosts — field-design and
 * label-placement overrides, embedded layouts, text, displays, views, badges, messages, timelines,
 * versions, usages, workflow actions) under the layout's visibility rules. Non-field content and code-supplied slot
 * overrides get a presentation boundary, so the host's label placement never leaks into them.
 * Field placements keep their
 * element props referentially stable, so a layout re-render does not defeat `React.memo` on the
 * field components. A display host may hide its empty
 * fields: their placements are dropped, each
 * leaves an empty-field reporter for the "+N empty" count, and a slot left with nothing renders no box.
 * A card (fieldset, collapse) none of whose slots has a placement renders nothing, on every host;
 * the dispatcher hands its structural elements the placed slots for that.
 * An embedded view counts the same way once it reports that it has no entries (`LayoutEmptyContent`),
 * and so does a list of workflow actions without any action.
 * The page areas at the layout's root level go to the page-area targets of the page host above;
 * every layout below (nested, embedded) gets none, so its page areas render inline. The same host
 * offers the place of the layout's sidebar rail (`sidebarRail`, enabled): the rail renders there,
 * its sections showing the placements mapped to their slot ids; a layout below has no rail. A host
 * that shows no page of its own (`railPage`, the form of a chosen kanban card) gets the page (the
 * root region, or the plain fields without a layout) as the rail's first section. The placement
 * conditions of the slots inside a page area are evaluated with that page area's placement as the
 * `ctx_pageArea` pseudo field (`placed` / `inline`), like the structural nodes of its region; every
 * other placement without it. A container placement (a placed card `fieldset`, placed `tabs`)
 * renders the placements that name it as their `parent` in its inner slots (`herp-types`
 * `utils/layoutContainers`); a placement whose parent breaks the rule renders in its own slot. A container is gated like a layout node by
 * its placement id, so a visibility group hides it with its content. Placed tabs with a label sit in
 * the frame of a placed card.
 */

/** A pre-rendered field component the host (`FieldsLayer`,
 *  `DisplayFieldsLayer`) hands down to the layout dispatcher. NOT to be
 *  confused with `ILayoutElement` in herp-types — that union describes the
 *  layout's structural block elements (`{ slot }`, `{ heading }`, …). */
export interface ILayoutHostElement {
    hid: HerpId;
    key?: string;
    component: React.ReactElement;
    /** Whether the field's value is empty (per `isEmptyValue`). Only consulted when the host hides
     *  empty fields. */
    empty?: boolean;
}

type Props = {
    elements: Array<ILayoutHostElement>;
    configuration: LayoutField;
    /** Code-only slot overrides: render a host-supplied node into a named
     *  slot, bypassing the persisted element config. Keyed by `slotId`; a
     *  slot present here wins over any config element for the same id. Used
     *  for live/synthetic content a Display can't express (e.g. an app
     *  health probe) — the layout just declares an empty `{ slot: { id } }`. */
    slotOverrides?: Record<string, React.ReactNode>;
    /** Which kind of host renders this layout: a display reads its record and
     *  renders a placement's `displayWidget ?? widget`; a form edits it and
     *  renders `widget` only. Unset behaves as a form (the legacy rule). */
    host?: LayoutHostKind;
    /** The host hides its empty fields (a display with `hideEmptyFields`). Effective only on a
     *  display host and while the viewer's show-empty switch is off. A form host always hides the
     *  elements marked `empty` (its layer marks only locked, empty fields). */
    hideEmpty?: boolean;
};

/** The kind of host a layout renders in (see {@link Props.host}). */
export type LayoutHostKind = 'display' | 'form';

/** Context every slot-element renderer receives. `slot` carries the full
 *  mapping (variant payload + `widget` / `displayWidget` overrides);
 *  `hostElements` is the rendered field-component list the host built — only
 *  the `field` renderer needs to look up by hid here; `host` picks which
 *  widget override applies. */
type RendererCtx = {
    slot: ILayoutSlotMapping;
    hostElements: Array<ILayoutHostElement>;
    host?: LayoutHostKind;
    /** The slot map being built: a container renders its inner slots from it. */
    slotMap: Map<string, React.ReactNode>;
};

/** Renderer signature: return the rendered node (will be keyed by the caller)
 *  or `undefined` to drop the slot silently. */
type ElementRenderer = (ctx: RendererCtx) => React.ReactNode | undefined;

/**
 * Single dispatch point for all slot variants. Adding a new Block variant =
 * adding a herp-types `ILayoutSlotElement` entry + one renderer here. The
 * map is keyed by `LayoutSlotElementVariantKey`, so a missing entry is a
 * compile-time error once the union grows.
 */
/** The host's pre-rendered field component a `field` placement points at, matched by hid. */
function matchHostElement(slot: ILayoutSlotMapping, hostElements: Array<ILayoutHostElement>): ILayoutHostElement | undefined {
    const fieldHid = slot.element.field?.fieldReference;
    const fieldHidStr = typeof fieldHid === 'string'
        ? fieldHid
        : fieldHid ? getHid(fieldHid) : '';
    if (!fieldHidStr) return undefined;
    return hostElements.find((el) => getHid(el.hid) === fieldHidStr);
}


const LAYOUT_ELEMENT_RENDERERS: Record<LayoutSlotElementVariantKey, ElementRenderer> = {
    field: ({ slot, hostElements, host }) => {
        // Match against the host's pre-rendered field components by hid.
        // Without a match (field present on the form but not surfaced into
        // the renderer's element list) the slot drops silently — same as
        // the legacy behaviour.
        const match = matchHostElement(slot, hostElements);
        if (!match) return undefined;
        let component = match.component;
        // Per-placement widget override. A display host renders the placement's read
        // widget when it has one; a form host never does (it edits the value).
        const override = host === 'display' ? (slot.displayWidget ?? slot.widget) : slot.widget;
        if (override) {
            // Passed as is (never copied): a stable reference keeps `React.memo` on the
            // field component intact when the layout re-renders.
            component = { ...component, props: { ...component.props, widget: override } };
        }
        // The placement's label placement as context: reaches form inputs and display
        // fields alike, and hosts that wrap their field components.
        const placed = slot.labelPlacement
            ? (
                <FieldPresentationProvider labelPlacement={slot.labelPlacement}>
                    {component}
                </FieldPresentationProvider>
            )
            : component;
        // Test aid: a coloured frame naming field and widget (see WidgetDebugFrame).
        if (widgetDebugEnabled()) {
            return <WidgetDebugFrame label={widgetDebugLabel(match.key ?? getHid(match.hid), override)}>{placed}</WidgetDebugFrame>;
        }
        return placed;
    },
    embeddedLayout: ({ slot }) => {
        const ref = slot.element.embeddedLayout?.embeddedReference;
        const hid = typeof ref === 'string' ? ref : ref ? getHid(ref) : '';
        if (!hid) return undefined;
        return <LayoutEmbedded configurationId={hid} />;
    },
    text: ({ slot }) => {
        const text = slot.element.text;
        if (!text) return undefined;
        return <LayoutText text={text} />;
    },
    display: ({ slot }) => {
        const display = slot.element.display;
        if (!display) return undefined;
        return <LayoutDisplay display={display} />;
    },
    view: ({ slot }) => {
        const view = slot.element.view;
        if (!view) return undefined;
        return <LayoutView view={view} />;
    },
    timeline: ({ slot }) => {
        const timeline = slot.element.timeline;
        if (!timeline) return undefined;
        const hid = getHid(timeline.timelineReference);
        if (!hid) return undefined;
        return <LayoutTimeline configurationId={hid} />;
    },
    badge: ({ slot }) => {
        const badge = slot.element.badge;
        if (!badge) return undefined;
        return <LayoutBadge badge={badge} />;
    },
    message: ({ slot }) => {
        const message = slot.element.message;
        if (!message) return undefined;
        return <LayoutMessage message={message} />;
    },
    versions: ({ slot }) => {
        const versions = slot.element.versions;
        if (!versions) return undefined;
        return <LayoutVersions title={versions.title} />;
    },
    usages: ({ slot }) => {
        const usages = slot.element.usages;
        if (!usages) return undefined;
        return <LayoutUsages title={usages.title} />;
    },
    workflowActions: ({ slot }) => {
        const workflowActions = slot.element.workflowActions;
        if (!workflowActions) return undefined;
        return <LayoutWorkflowActions {...workflowActions} />;
    },
    fieldset: ({ slot, slotMap }) => {
        const fieldset = slot.element.fieldset;
        if (!fieldset) return undefined;
        // The card's region holds one slot per inner slot of the container; without an id nothing
        // can name the card as its parent, so it stays empty.
        const id = slot._hid ?? '';
        const region: ILayoutRegion = {
            id: `${id}/region`,
            layout: 'stack',
            elements: id ? containerSlotsOf(slot.element).map((inner) => ({ slot: { id: containerSlotKey(id, inner) } })) : [],
        };
        return <LayoutFieldset data={{ id, props: { ...fieldset, region } }} slotMap={slotMap} />;
    },
    tabs: ({ slot, slotMap }) => {
        const tabs = slot.element.tabs;
        if (!tabs) return undefined;
        // One tab per inner slot; without an id nothing can name the tabs as their parent, so the
        // tabs stay empty. With a label the tabs sit in the frame of a placed card.
        const id = slot._hid ?? '';
        const { tabs: list, defaultTab, label, ...frame } = tabs;
        const data: ILayoutTabsData = {
            id: `${id}/tabs`,
            props: {
                defaultTab,
                tabs: containerSlotsOf(slot.element).map((inner) => {
                    const tab = list.find((t) => t.id === inner)!;
                    return {
                        id: inner, label: tab.label, icon: tab.icon,
                        region: { id: `${id}/${inner}/region`, layout: 'stack', elements: id ? [{ slot: { id: containerSlotKey(id, inner) } }] : [] },
                    };
                }),
            },
        };
        if (!label) return <LayoutTabs data={data} slotMap={slotMap} />;
        const region: ILayoutRegion = { id: `${id}/region`, layout: 'stack', elements: [{ tabs: data }] };
        return <LayoutFieldset data={{ id, props: { ...frame, label, region } }} slotMap={slotMap} />;
    },
};

/** How the dispatcher treats empty fields: `hiding` drops them. */
type EmptyFieldHiding = {
    hiding: boolean;
    /** Whether content that reports itself empty (embedded views, …) is dropped too: a display
     *  host only; a form keeps its lists, it hides only the fields its layer marks. */
    hidingContent: boolean;
    /** Keys of the non-field placements that report themselves empty (see `LayoutEmptyContent`). */
    emptyContent: ReadonlySet<string>;
    /** Report sink of those placements. */
    onReportEmptyContent: (placementKey: string, empty: boolean) => void;
};

/** The placements whose content is fields of the host: no presentation boundary around them. */
const HOLDS_FIELDS: ReadonlySet<LayoutSlotElementVariantKey> = new Set<LayoutSlotElementVariantKey>(['field', 'fieldset', 'tabs']);

/** The non-field placements that can tell whether they have anything to show. */
const REPORTS_EMPTY: ReadonlySet<LayoutSlotElementVariantKey> = new Set<LayoutSlotElementVariantKey>(['view', 'workflowActions']);

const NO_EMPTY_CONTENT: ReadonlySet<string> = new Set<string>();

const NO_PAGE_AREA_SLOTS: ReadonlyMap<string, PageAreaPlacement> = new Map();

/** Slot id → placement of the page area whose region holds the slot (the innermost one), the same
 *  placement `LayoutPageArea` gives that region: only a root-level page area with a target for its
 *  area is `placed`. Slots outside every page area are absent. */
function pageAreaSlotPlacements(root: ILayoutRegion | undefined, targets: PageAreaTargets | null): ReadonlyMap<string, PageAreaPlacement> {
    if (!root) return NO_PAGE_AREA_SLOTS;
    const placements = new Map<string, PageAreaPlacement>();
    const walk = (region: ILayoutRegion, atRoot: boolean, placement: PageAreaPlacement | undefined) => {
        for (const element of region?.elements ?? []) {
            if (!element || typeof element !== 'object') continue;
            if ('slot' in element) {
                if (placement && element.slot?.id) placements.set(element.slot.id, placement);
                continue;
            }
            const inner = 'pageArea' in element && element.pageArea
                ? pageAreaPlacement(element.pageArea.props?.area, atRoot, targets)
                : placement;
            for (const child of layoutChildRegions(element)) walk(child, false, inner);
        }
    };
    walk(root, true, undefined);
    return placements.size > 0 ? placements : NO_PAGE_AREA_SLOTS;
}

/** Resolve slot elements: map slotId → component(s). Walks the layout's
 *  slot list and dispatches each `slot.element` to its variant renderer.
 *  While hiding empty fields, an empty field placement is dropped in favour
 *  of an empty-field reporter; `emptiedSlots` lists the slots whose every
 *  placement went that way. A slot inside a page area evaluates its
 *  placements' conditions with that page area's placement (`pageAreaSlots`). */
function buildSlotMap(
    hostElements: Array<ILayoutHostElement>,
    config: ILayoutConfiguration,
    visibility: LayoutVisibilityApi,
    host: LayoutHostKind | undefined,
    empty: EmptyFieldHiding,
    pageAreaSlots: ReadonlyMap<string, PageAreaPlacement>,
): { slotMap: Map<string, React.ReactNode>; emptiedSlots: Set<string>; placedSlots: Set<string> } {
    const slotNodes = new Map<string, React.ReactNode[]>();
    const push = (slotId: string, node: React.ReactNode) => {
        const arr = slotNodes.get(slotId) ?? [];
        arr.push(node);
        slotNodes.set(slotId, arr);
    };
    // Slots with an empty-field drop, and slots with any other outcome (rendered or dropped for
    // another reason) — only the first minus the second lose their box.
    const emptyDropSlots = new Set<string>();
    const otherSlots = new Set<string>();
    // One derived visibility per page-area placement, built on first use.
    const scopedVisibility = new Map<PageAreaPlacement, LayoutVisibilityApi>();
    const visibilityOf = (slotId: string): LayoutVisibilityApi => {
        const placement = pageAreaSlots.get(slotId);
        if (!placement) return visibility;
        let scoped = scopedVisibility.get(placement);
        if (!scoped) {
            scoped = visibility.withContext({ pageArea: placement });
            scopedVisibility.set(placement, scoped);
        }
        return scoped;
    };

    // The map the containers read their inner slots from: filled below, read when rendered.
    const slotMap = new Map<string, React.ReactNode>();
    // Where each placement renders: its slot, or the inner slot of the container it names.
    const resolved = resolvePlacementSlots(config.slots);

    for (let i = 0; i < config.slots.length; i++) {
        const slot = config.slots[i];
        const { slotKey, outerSlotId } = resolved[i];
        const kind = getSlotElementKind(slot.element);
        if (!kind) { otherSlots.add(slotKey); continue; }
        // Per-placement inline visibility — drop the placement when its
        // condition is false. (Structural / slot-level gating happens in
        // LayoutElement via the visibility context.) A container is gated like a
        // layout node, by its placement id.
        const slotVisibility = visibilityOf(outerSlotId);
        if (!slotVisibility.isConditionVisible(slot.condition ?? undefined)) { otherSlots.add(slotKey); continue; }
        if (isContainerKind(kind) && slot._hid && !slotVisibility.isNodeVisible(slot._hid)) { otherSlots.add(slotKey); continue; }
        if (kind === 'field' && empty.hiding) {
            const match = matchHostElement(slot, hostElements);
            if (match?.empty) {
                const pathId = match.key ?? getHid(match.hid);
                push(slotKey, <LayoutEmptyFieldReporter key={`${slotKey}-${i}`} pathId={pathId} />);
                emptyDropSlots.add(slotKey);
                continue;
            }
        }
        const placementKey = `${slotKey}-${i}`;
        // Content that reports itself empty counts like a hidden empty field while the host
        // hides those; it stays mounted (hidden) so it keeps watching its data.
        const contentEmpty = REPORTS_EMPTY.has(kind) && empty.emptyContent.has(placementKey);
        if (contentEmpty && empty.hidingContent) emptyDropSlots.add(slotKey);
        else otherSlots.add(slotKey);
        const renderer = LAYOUT_ELEMENT_RENDERERS[kind];
        const node = renderer({ slot, hostElements, host, slotMap });
        if (!node) continue;
        // Non-field content (timelines, embedded views/displays, badges, …) starts from the
        // system label defaults instead of the host's; a card holds the host's fields.
        let content = HOLDS_FIELDS.has(kind) ? node : <FieldPresentationBoundary>{node}</FieldPresentationBoundary>;
        if (REPORTS_EMPTY.has(kind)) {
            content = (
                <LayoutEmptyContent placementKey={placementKey} hiding={empty.hidingContent} empty={contentEmpty} onReport={empty.onReportEmptyContent}>
                    {content}
                </LayoutEmptyContent>
            );
        }
        const keyed = <React.Fragment key={placementKey}>{content}</React.Fragment>;
        push(slotKey, keyed);
    }

    for (const [slotId, nodes] of slotNodes) {
        slotMap.set(slotId, <>{nodes}</>);
    }
    const emptiedSlots = new Set<string>();
    for (const slotId of emptyDropSlots) {
        if (!otherSlots.has(slotId)) emptiedSlots.add(slotId);
    }
    // Where the placements render: a placement naming a container fills the container's inner slot.
    const placedSlots = new Set(resolved.map(({ slotKey }) => slotKey));
    return { slotMap, emptiedSlots, placedSlots };
}

export default function Layout({ elements, configuration, slotOverrides, host, hideEmpty }: Props) {
    // Hooks must run unconditionally (before the no-config early return). The
    // visibility hook tolerates an undefined config (→ everything visible).
    const config = configuration?.[0];
    const visibility = useLayoutVisibility(config);
    // Empty fields are hidden on a display host that asks for it, unless the
    // viewer switched them back on. A form host hides only the fields its layer
    // marks empty: the ones nobody can fill there (see FieldsLayer).
    const showEmpty = useAtomValue(showEmptyFieldsAtom);
    const hidingOnDisplay = hideEmpty === true && !showEmpty && host === 'display';
    const hidingEmpty = hidingOnDisplay || (!showEmpty && host === 'form');
    // The non-field placements (embedded views) that reported they have nothing to show.
    const [emptyContent, setEmptyContent] = useState<ReadonlySet<string>>(NO_EMPTY_CONTENT);
    const onReportEmptyContent = useCallback((placementKey: string, empty: boolean) => {
        setEmptyContent((current) => {
            if (current.has(placementKey) === empty) return current;
            const next = new Set(current);
            if (empty) next.add(placementKey);
            else next.delete(placementKey);
            return next;
        });
    }, []);
    // The page host's targets serve this layout only; layouts nested below render inline.
    const pageTargets = usePageAreaTargets();
    const layoutRoot = config?.layout?.root;
    const pageAreaSlots = useMemo(() => pageAreaSlotPlacements(layoutRoot, pageTargets), [layoutRoot, pageTargets]);
    // A host without a page of its own (the form of a kanban card): the page is the rail's first section.
    const railPage = pageTargets?.sidebarRail !== undefined ? pageTargets.railPage : undefined;

    if (!configuration || configuration.length === 0 || !config) {
        const shown = hidingEmpty
            ? elements.filter((el) => !el.empty)
            : elements;
        const fields = <>
            <HtmlComment text="LAYOUT: no-configuration (raw elements)" />
            {/* The fields stack; the list draws the lines between their rows. */}
            <FieldRowList>
                {shown.map((el) => (
                    <React.Fragment key={el.key}>{el.component}</React.Fragment>
                ))}
            </FieldRowList>
        </>;
        return <PageAreaTargetProvider value={null}>
            {railPage
                ? <LayoutRailPage railPage={railPage} target={pageTargets?.sidebarRail ?? null} disabled={pageTargets?.disabled}>{fields}</LayoutRailPage>
                : fields}
        </PageAreaTargetProvider>;
    }

    // After the `for`-removal each form/display carries exactly one layouts
    // entry; the renderer doesn't need to pick among siblings anymore.
    const root = config.layout.root;
    const sidebarRail = config.layout.sidebarRail;
    // `placedSlots`: every slot with a placement, whatever its condition says (a placement naming a
    // container counts for the container's inner slot): a card none of whose slots is listed renders
    // nothing (`isRegionWithoutPlacements`).
    const { slotMap, emptiedSlots, placedSlots } = buildSlotMap(elements, config, visibility, host, { hiding: hidingEmpty, hidingContent: hidingOnDisplay, emptyContent, onReportEmptyContent }, pageAreaSlots);
    // Code-supplied slot overrides win over the config element for the same id.
    if (slotOverrides) {
        for (const [slotId, node] of Object.entries(slotOverrides)) {
            slotMap.set(slotId, <FieldPresentationBoundary>{node}</FieldPresentationBoundary>);
            emptiedSlots.delete(slotId);
            placedSlots.add(slotId);
        }
    }

    const page = <LayoutRegion region={root} slotMap={slotMap} root />;

    return <PageAreaTargetProvider value={null}>
        <LayoutPageAreaScope value={pageTargets}>
            <LayoutVisibilityProvider value={visibility}>
                <LayoutSlotStateContext.Provider value={{ emptiedSlots, hidingEmpty: hidingOnDisplay, placedSlots }}>
                    <HtmlComment text={`LAYOUT: ${config.slots.length} slot(s)`} />
                    {!railPage && page}
                    {(sidebarRail?.enabled === true || railPage) && pageTargets?.sidebarRail !== undefined && (
                        <LayoutSidebarRail
                            layoutHid={getHid(config.layout._hid)}
                            sidebarRail={sidebarRail?.enabled === true ? sidebarRail : undefined}
                            slots={config.slots}
                            slotMap={slotMap}
                            target={pageTargets.sidebarRail}
                            disabled={pageTargets.disabled}
                            pageSection={railPage ? { title: railPage.title, icon: railPage.icon, header: railPage.header, action: railPage.action, children: page } : undefined}
                        />
                    )}
                </LayoutSlotStateContext.Provider>
            </LayoutVisibilityProvider>
        </LayoutPageAreaScope>
    </PageAreaTargetProvider>;
}

const NO_SLOTS: ReadonlyArray<ILayoutSlotMapping> = [];
const NO_SLOT_MAP = new Map<string, React.ReactNode>();

/**
 * The fields of a host without a layout as the page section of the rail (`railPage`): for the
 * layout dispatcher above and for a form's field layer, which stacks its fields without a layout.
 */
export function LayoutRailPage({ railPage, target, disabled, children }: {
    railPage: RailPage;
    target: HTMLElement | null;
    disabled?: boolean;
    children: React.ReactNode;
}): React.ReactElement {
    return <LayoutSidebarRail
        layoutHid={railPage.storageKey}
        slots={NO_SLOTS}
        slotMap={NO_SLOT_MAP}
        target={target}
        disabled={disabled}
        pageSection={{ title: railPage.title, icon: railPage.icon, header: railPage.header, action: railPage.action, children }}
    />;
}
