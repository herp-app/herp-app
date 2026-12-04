import type { ILayoutSidebarRail, ILayoutSlotMapping } from 'herp-types';
import type { ReactElement, ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAtomValue, useSetAtom } from 'jotai';
import { SidebarRail, type SidebarRailSection } from 'herp-ui';
import { LayoutSlotBox } from './LayoutElement';
import { useLayoutVisibilityContext } from './LayoutVisibility';
import { useLayoutSlotState } from './LayoutSlotState';
import { useT } from '../translation/Translation';
import RecordInfo, { useRecordInfo } from '../recordInfo/RecordInfo';
import { MenuButtonFullWidthContext } from '../fields/displayWidgets/string/FieldStringMarkdown';
import { useHostRecordHid, useTimelineCount } from '../timeline/useTimeline';
import { timelineHighlightAtom, timelineHighlightRecordAtom } from '../timeline/timelineHighlight';
import useWorkflowActions, { filterWorkflowActions } from '../workflowActions/useWorkflowActions';
import { getHid, isHidOrTempId } from '../../utils/helper';
import {
    setSidebarRailCollapsedAtom,
    setSidebarRailOpenSectionAtom,
    setSidebarRightWidthAtom,
    sidebarRailCollapsedAtom,
    sidebarRailOpenSectionAtom,
    sidebarRightWidthAtom,
} from '../../app/AppContext';
import ResizeHandle from '../../ui/resizeHandle/ResizeHandle';
import styles from './LayoutSidebarRail.module.css';

/**
 * @file The sidebar rail of a layout (`ILayout.sidebarRail`) on the herp-ui SidebarRail: the column
 * right of the page, beside the page header, over the full height of the tab. It is part of the
 * layout — rendered by `Layout` and portalled into the place its page host offers, so form atoms,
 * display state and data context reach it — and only where a page host offers the place: the page
 * of a tab and the detail pane of a list + detail view (both sit in the tab panel; in a narrow pane
 * the rail is the strip and opens over it). Layouts nested in a page (embedded, referenced, a record
 * modal) have no rail.
 *
 * Body: the rail's sections as an accordion, one open at a time. A section is a slot; it shows the
 * placements the host mapped to its id (timeline, embedded app widget, fields, …) and is left out
 * while it has none, while a visibility group hides it, — holding only timelines — without a
 * record, and — holding only workflow actions — while the record has none a person can start. A section holding timelines carries their event count; menu buttons in a section take
 * its full width. A section holding fields stays
 * mounted while it is closed or the rail collapsed, so its fields stay registered (validation
 * errors, the "+N empty" count); the others load only while open. Footer: the record's created /
 * updated lines, always, when the page has a record. A rail with neither renders nothing.
 *
 * Per person and layout the rail remembers its width (drag the left edge or use the arrow keys on
 * it, the app's shared `ResizeHandle`; at most half of the tab and never leaving the page less than
 * `MIN_PAGE_WIDTH`), whether it is collapsed to its strip, and the section the person opened last
 * (a rail nobody touched opens its first section; a remembered section that is not there right now
 * falls back to the first one). In a tab too narrow for both, the rail is the strip and opens over
 * the page. A jump to an entry of the record's timeline (a mention in a comment, opened from its
 * notification) opens the rail on the section with the timeline. This frame (`SidebarRailFrame`:
 * place, width, strip, open section) is also used by a
 * host that has a rail without a layout to render (the kanban view while no card is chosen).
 *
 * The page as a section: a host that shows no page of its own (`PageAreaTargets.railPage`, the form
 * of a chosen kanban card) hands the layout's page in as `pageSection`. It is then the rail's first
 * section, always there and always mounted (its fields stay registered), with the host's header
 * above it and the host's action (a ⋮ menu) beside its title; the layout's own sections follow. The rail then also renders for a layout without one.
 */

/** Width of the rail until a person resizes it, and its smallest width (px). */
const DEFAULT_WIDTH = 360;
const MIN_WIDTH = 280;
/** What the rail always leaves to the page (px). */
const MIN_PAGE_WIDTH = 480;
/** Below this tab width the rail no longer fits beside the page: strip, opening as an overlay. */
const NARROW_TAB_WIDTH = MIN_PAGE_WIDTH + MIN_WIDTH;

/** The widest the rail may be in a tab of `tabWidth`: half the tab, leaving the page its minimum. */
export function maxSidebarRailWidth(tabWidth: number): number {
    return Math.max(MIN_WIDTH, Math.min(tabWidth / 2, tabWidth - MIN_PAGE_WIDTH));
}

/** `width` within the rail's limits for a tab of `tabWidth` (unknown tab width: only the minimum). */
export function clampSidebarRailWidth(width: number, tabWidth: number | undefined): number {
    const max = tabWidth ? maxSidebarRailWidth(tabWidth) : Number.POSITIVE_INFINITY;
    return Math.round(Math.max(MIN_WIDTH, Math.min(width, max)));
}

/** Tracks the width of `element` (the tab's page row). */
function useElementWidth(element: HTMLElement | null): number | undefined {
    const [width, setWidth] = useState<number | undefined>(undefined);
    useEffect(() => {
        if (!element) {
            setWidth(undefined);
            return undefined;
        }
        setWidth(element.getBoundingClientRect().width || undefined);
        if (typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver((entries) => {
            const next = entries[0]?.contentRect.width;
            if (next) setWidth(next);
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [element]);
    return width;
}

/** The timeline hids placed in the slot `slotId`, and whether the slot holds nothing else. */
function timelinesOf(slots: ReadonlyArray<ILayoutSlotMapping>, slotId: string): { hids: string[]; only: boolean } {
    const placements = slots.filter((slot) => slot.slotId === slotId);
    const hids = placements
        .map((slot) => (slot.element?.timeline ? getHid(slot.element.timeline.timelineReference) : ''))
        .filter((hid) => hid !== '');
    return { hids, only: placements.length > 0 && hids.length === placements.length };
}

/** Whether the slot `slotId` holds workflow actions and nothing else: such a section is left out
 *  while the record has no action a person can start. */
function onlyWorkflowActions(slots: ReadonlyArray<ILayoutSlotMapping>, slotId: string): boolean {
    const placements = slots.filter((slot) => slot.slotId === slotId);
    return placements.length > 0 && placements.every((slot) => !!slot.element?.workflowActions);
}

/** Whether the slot `slotId` holds a field placement: such a section stays mounted while it is closed
 *  or the rail collapsed, so its fields stay registered (validation errors, the "+N empty" count). */
function holdsFields(slots: ReadonlyArray<ILayoutSlotMapping>, slotId: string): boolean {
    return slots.some((slot) => slot.slotId === slotId && !!slot.element?.field);
}

/** Id of the page's section in the rail (see `pageSection`); no layout section may use it. */
export const SIDEBAR_RAIL_PAGE_SECTION = '__page';

type FrameProps = {
    /** The key the width, the collapsed state and the open section are remembered under: the layout's hid. */
    storageKey: string;
    /** The place the page host offers; `null` while it is not attached. */
    target: HTMLElement | null;
    /** The sections, ready for the kit rail (translated titles, content). */
    sections: ReadonlyArray<SidebarRailSection>;
    footer?: ReactNode;
    /** Only the strip, whatever the person chose, and it does not open (nothing to show yet, e.g. a
     *  kanban without a chosen card). A press on a section's icon still remembers that section. */
    stripOnly?: boolean;
    /** A section to show now, because a jump leads into it (a mention in a comment of the timeline):
     *  the rail opens, on this section, as if the person had opened it. */
    reveal?: string;
};

/**
 * The rail in its place: portalled into `target`, with the width, the collapsed state and the open
 * section the person left it in (per `storageKey`), the resize handle on its left edge, and the
 * strip that opens over the page in a narrow tab.
 */
export function SidebarRailFrame({ storageKey, target, sections, footer, stripOnly = false, reveal }: FrameProps): ReactElement | null {
    const t = useT();

    // Width and collapsed state, per person and layout.
    const widthKey = `sidebarRail:${storageKey}`;
    const storedWidth = useAtomValue(sidebarRightWidthAtom)[widthKey] ?? DEFAULT_WIDTH;
    const setStoredWidth = useSetAtom(setSidebarRightWidthAtom);
    const storedCollapsed = useAtomValue(sidebarRailCollapsedAtom)[storageKey] === true;
    const setStoredCollapsed = useSetAtom(setSidebarRailCollapsedAtom);
    const tabWidth = useElementWidth(target?.parentElement ?? null);
    const narrow = tabWidth !== undefined && tabWidth < NARROW_TAB_WIDTH;
    // In a narrow tab the rail is the strip until it is opened there (not remembered).
    const [narrowOpen, setNarrowOpen] = useState(false);
    const collapsed = stripOnly || (narrow ? !narrowOpen : storedCollapsed);
    const width = clampSidebarRailWidth(storedWidth, tabWidth);
    const onCollapse = useCallback((next: boolean) => {
        if (narrow) setNarrowOpen(!next);
        else setStoredCollapsed({ key: storageKey, collapsed: next });
    }, [narrow, storageKey, setStoredCollapsed]);

    // The open section, per person and layout: the first one until a person picks another (or
    // closes them all); a remembered section that is not there right now falls back to the first.
    const storedOpen = useAtomValue(sidebarRailOpenSectionAtom)[storageKey];
    const setStoredOpen = useSetAtom(setSidebarRailOpenSectionAtom);
    const openSection = storedOpen === null || sections.some((section) => section.id === storedOpen)
        ? storedOpen as string | null
        : sections[0]?.id ?? null;
    const onOpenSectionChange = useCallback((section: string | null) => {
        setStoredOpen({ key: storageKey, section });
    }, [storageKey, setStoredOpen]);

    // A jump into a section: open it and the rail. A closed section or the strip would leave the
    // jump with nothing to scroll to.
    useEffect(() => {
        if (!reveal) return;
        setStoredOpen({ key: storageKey, section: reveal });
        if (narrow) setNarrowOpen(true);
        else setStoredCollapsed({ key: storageKey, collapsed: false });
    }, [reveal, storageKey, narrow, setStoredOpen, setStoredCollapsed]);

    if (!target) return null;

    return createPortal(
        <div
            className={styles.root}
            style={collapsed ? undefined : { width }}
            data-collapsed={collapsed ? '' : undefined}
            data-overlay={narrow && !collapsed ? '' : undefined}
        >
            {!collapsed && !narrow && (
                <ResizeHandle
                    edge="left"
                    width={width}
                    label={t('Resize sidebar')}
                    onChange={(next) => setStoredWidth({ key: widthKey, width: clampSidebarRailWidth(next, tabWidth) })}
                />
            )}
            <SidebarRail
                className={styles.rail}
                sections={sections}
                openSection={openSection}
                onOpenSectionChange={onOpenSectionChange}
                collapsed={collapsed}
                onCollapse={stripOnly ? undefined : onCollapse}
                collapseLabel={t('Collapse sidebar')}
                expandLabel={t('Expand sidebar')}
                footer={footer}
            />
        </div>,
        target,
    );
}

/** The page of a host as the rail's first section (see `PageAreaTargets.railPage`). */
export type SidebarRailPageSection = {
    /** Title of the section, already translated. */
    title: string;
    icon?: string;
    /** Shown above the page inside the section. */
    header?: ReactNode;
    /** One small control in the section's header, beside its title (e.g. a ⋮ menu). */
    action?: ReactNode;
    /** The page: the layout's root region, or the host's fields without a layout. */
    children: ReactNode;
};

type Props = {
    /** Hid of the layout: the key the rail's width, collapsed state and open section are remembered under. */
    layoutHid: string;
    /** The layout's rail; none for a layout without a rail whose page is a section (`pageSection`). */
    sidebarRail?: ILayoutSidebarRail;
    /** The host's slot mappings (which placements sit in which section). */
    slots: ReadonlyArray<ILayoutSlotMapping>;
    /** The rendered placements by slot id, as the layout built them. */
    slotMap: Map<string, ReactNode>;
    /** The place the page host offers; `null` while it is not attached. */
    target: HTMLElement | null;
    /** The host's record may not be updated: every control in the rail's sections is disabled. */
    disabled?: boolean;
    /** The page as the rail's first section, for a host that shows no page of its own. */
    pageSection?: SidebarRailPageSection;
};

type VisibleSection = {
    section: NonNullable<ILayoutSidebarRail['sections']>[number];
    timelines: { hids: string[]; only: boolean };
    /** The section holds fields: its content stays mounted while closed or collapsed. */
    keepMounted: boolean;
};

export default function LayoutSidebarRail({ layoutHid, sidebarRail, slots, slotMap, target, disabled, pageSection }: Props): ReactElement | null {
    const t = useT();
    const visibility = useLayoutVisibilityContext();
    const { emptiedSlots } = useLayoutSlotState();
    const recordHid = useHostRecordHid();
    const hasRecord = isHidOrTempId(recordHid);
    const recordInfo = useRecordInfo(hasRecord ? recordHid : undefined);
    const highlight = useAtomValue(timelineHighlightAtom);
    const highlightRecord = useAtomValue(timelineHighlightRecordAtom);

    // The layout's sections that show something.
    const railSections = sidebarRail?.sections;
    // The record's workflow actions, asked for only when a section holds nothing else. The element
    // in the section reads the same cached list.
    const watchesActions = useMemo(
        () => (railSections ?? []).some((section) => !!section?.id && onlyWorkflowActions(slots, section.id)),
        [railSections, slots],
    );
    const { actions } = useWorkflowActions(watchesActions && hasRecord ? recordHid : undefined);
    // Known to be none in a section: no record, or the list arrived and every element there keeps no
    // action after its settings (group, excluded workflows). While it loads the section stays.
    const noActionsIn = useCallback((slotId: string) => {
        if (!hasRecord) return true;
        if (actions === undefined) return false;
        return slots
            .filter((slot) => slot.slotId === slotId && !!slot.element?.workflowActions)
            .every((slot) => (filterWorkflowActions(actions, slot.element?.workflowActions ?? {}) ?? []).length === 0);
    }, [hasRecord, actions, slots]);
    const sections = useMemo<VisibleSection[]>(() => (railSections ?? []).flatMap((section) => {
        if (!section?.id || !slotMap.has(section.id) || emptiedSlots.has(section.id)) return [];
        if (!visibility.isNodeVisible(section.id)) return [];
        const timelines = timelinesOf(slots, section.id);
        // A timeline needs a record: a section of timelines only has nothing to show on a create form.
        if (timelines.only && !hasRecord) return [];
        // Workflow actions need a record too, and at least one action the person can start.
        if (onlyWorkflowActions(slots, section.id) && noActionsIn(section.id)) return [];
        return [{ section, timelines, keepMounted: holdsFields(slots, section.id) }];
    }), [railSections, slotMap, emptiedSlots, visibility, slots, hasRecord, noActionsIn]);

    // The counts of the sections' timelines: one count hook per section, so each section is an own
    // component reporting its count up.
    const [counts, setCounts] = useState<Record<string, number | undefined>>({});
    const reportCount = useCallback((id: string, count: number | undefined) => {
        setCounts((current) => (current[id] === count ? current : { ...current, [id]: count }));
    }, []);

    // Only sections make the rail: the created / updated footer alone is no reason for one (designer, 2026-11-25).
    if (sections.length === 0 && !pageSection) return null;
    if (!target) return null;

    // A jump to an entry of this record's timeline (a mention in a comment): the section with the
    // timeline has to be open, else the entry is not there to scroll to.
    const reveal = highlight !== '' && highlightRecord === recordHid
        ? sections.find(({ timelines }) => timelines.hids.length > 0)?.section.id
        : undefined;

    const kitSections: SidebarRailSection[] = sections.map(({ section, timelines, keepMounted }) => {
        const count = timelines.hids.length > 0 ? counts[section.id] : undefined;
        return {
            id: section.id,
            title: t(section.label),
            icon: section.icon || undefined,
            count,
            countLabel: count !== undefined ? t('$count entries', { '$count': count }) : undefined,
            keepMounted,
            children: (
                <fieldset disabled={!!disabled} className={styles.body} data-padded={timelines.only ? undefined : ''}>
                    {/* Menu buttons in a section (e.g. the workflows of "Actions") stack at full width. */}
                    <MenuButtonFullWidthContext.Provider value>
                        <LayoutSlotBox data={{ id: section.id }}>{slotMap.get(section.id) ?? null}</LayoutSlotBox>
                    </MenuButtonFullWidthContext.Provider>
                </fieldset>
            ),
        };
    });
    if (pageSection) {
        kitSections.unshift({
            id: SIDEBAR_RAIL_PAGE_SECTION,
            title: pageSection.title,
            icon: pageSection.icon ?? 'edit',
            action: pageSection.action,
            // The page holds the host's fields: it stays mounted while another section is open.
            keepMounted: true,
            children: (
                <fieldset disabled={!!disabled} className={styles.body} data-padded="">
                    {pageSection.header}
                    {pageSection.children}
                </fieldset>
            ),
        });
    }

    return (
        <>
            {sections.map(({ section, timelines }) => timelines.hids.length > 0 && (
                <SectionCount key={section.id} id={section.id} timelineHids={timelines.hids} onCount={reportCount} />
            ))}
            <SidebarRailFrame
                storageKey={layoutHid}
                target={target}
                sections={kitSections}
                footer={recordInfo ? <RecordInfo info={recordInfo} /> : undefined}
                reveal={reveal}
            />
        </>
    );
}

/** Loads the event count of a section's timelines and reports it; renders nothing. */
function SectionCount({ id, timelineHids, onCount }: { id: string; timelineHids: string[]; onCount: (id: string, count: number | undefined) => void }): null {
    const count = useTimelineCount(timelineHids);
    useEffect(() => {
        onCount(id, count);
    }, [id, count, onCount]);
    return null;
}
