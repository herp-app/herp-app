import type { ILayoutSidebarRail, ILayoutSlotMapping } from 'herp-types';
import type { ReactElement, ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { getHid, isHidOrTempId } from '../../utils/helper';
import {
    setSidebarRailCollapsedAtom,
    setSidebarRightWidthAtom,
    sidebarRailCollapsedAtom,
    sidebarRightWidthAtom,
} from '../../app/AppContext';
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
 * while it has none, while a visibility group hides it, and — holding only timelines — without a
 * record. A section holding timelines carries their event count; menu buttons in a section take
 * its full width. A section holding fields stays
 * mounted while it is closed or the rail collapsed, so its fields stay registered (validation
 * errors, the "+N empty" count); the others load only while open. Footer: the record's created /
 * updated lines, always, when the page has a record. A rail with neither renders nothing.
 *
 * Per person and layout the rail remembers its width (drag the left edge or use the arrow keys on
 * it; at most half of the tab and never leaving the page less than `MIN_PAGE_WIDTH`) and whether it
 * is collapsed to its strip. In a tab too narrow for both, the rail is the strip and opens over the
 * page.
 */

/** Width of the rail until a person resizes it, and its smallest width (px). */
const DEFAULT_WIDTH = 360;
const MIN_WIDTH = 280;
/** What the rail always leaves to the page (px). */
const MIN_PAGE_WIDTH = 480;
/** Below this tab width the rail no longer fits beside the page: strip, opening as an overlay. */
const NARROW_TAB_WIDTH = MIN_PAGE_WIDTH + MIN_WIDTH;
/** Width step of the arrow keys on the resize handle (px). */
const KEY_STEP = 16;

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

/** Whether the slot `slotId` holds a field placement: such a section stays mounted while it is closed
 *  or the rail collapsed, so its fields stay registered (validation errors, the "+N empty" count). */
function holdsFields(slots: ReadonlyArray<ILayoutSlotMapping>, slotId: string): boolean {
    return slots.some((slot) => slot.slotId === slotId && !!slot.element?.field);
}

type Props = {
    /** Hid of the layout: the key the rail's width and collapsed state are remembered under. */
    layoutHid: string;
    sidebarRail: ILayoutSidebarRail;
    /** The host's slot mappings (which placements sit in which section). */
    slots: ReadonlyArray<ILayoutSlotMapping>;
    /** The rendered placements by slot id, as the layout built them. */
    slotMap: Map<string, ReactNode>;
    /** The place the page host offers; `null` while it is not attached. */
    target: HTMLElement | null;
    /** The host's record may not be updated: every control in the rail's sections is disabled. */
    disabled?: boolean;
};

export default function LayoutSidebarRail({ layoutHid, sidebarRail, slots, slotMap, target, disabled }: Props): ReactElement | null {
    const t = useT();
    const visibility = useLayoutVisibilityContext();
    const { emptiedSlots } = useLayoutSlotState();
    const recordHid = useHostRecordHid();
    const hasRecord = isHidOrTempId(recordHid);
    const recordInfo = useRecordInfo(hasRecord ? recordHid : undefined);

    // The sections that show something.
    const sections = useMemo(() => (sidebarRail.sections ?? []).flatMap((section) => {
        if (!section?.id || !slotMap.has(section.id) || emptiedSlots.has(section.id)) return [];
        if (!visibility.isNodeVisible(section.id)) return [];
        const timelines = timelinesOf(slots, section.id);
        // A timeline needs a record: a section of timelines only has nothing to show on a create form.
        if (timelines.only && !hasRecord) return [];
        return [{ section, timelines, keepMounted: holdsFields(slots, section.id) }];
    }), [sidebarRail.sections, slotMap, emptiedSlots, visibility, slots, hasRecord]);

    // Width and collapsed state, per person and layout.
    const widthKey = `sidebarRail:${layoutHid}`;
    const storedWidth = useAtomValue(sidebarRightWidthAtom)[widthKey] ?? DEFAULT_WIDTH;
    const setStoredWidth = useSetAtom(setSidebarRightWidthAtom);
    const storedCollapsed = useAtomValue(sidebarRailCollapsedAtom)[layoutHid] === true;
    const setStoredCollapsed = useSetAtom(setSidebarRailCollapsedAtom);
    const tabWidth = useElementWidth(target?.parentElement ?? null);
    const narrow = tabWidth !== undefined && tabWidth < NARROW_TAB_WIDTH;
    // In a narrow tab the rail is the strip until it is opened there (not remembered).
    const [narrowOpen, setNarrowOpen] = useState(false);
    const collapsed = narrow ? !narrowOpen : storedCollapsed;
    const width = clampSidebarRailWidth(storedWidth, tabWidth);
    const onCollapse = useCallback((next: boolean) => {
        if (narrow) setNarrowOpen(!next);
        else setStoredCollapsed({ key: layoutHid, collapsed: next });
    }, [narrow, layoutHid, setStoredCollapsed]);

    // The open section: the first one until a person picks another; a section that left falls back.
    const [openChoice, setOpenChoice] = useState<string | null | undefined>(undefined);
    const openSection = openChoice === null || sections.some(({ section }) => section.id === openChoice)
        ? openChoice as string | null
        : sections[0]?.section.id ?? null;

    if (sections.length === 0 && !recordInfo) return null;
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
                    width={width}
                    label={t('Resize sidebar')}
                    onChange={(next) => setStoredWidth({ key: widthKey, width: clampSidebarRailWidth(next, tabWidth) })}
                />
            )}
            <RailSections
                sections={sections}
                slotMap={slotMap}
                disabled={disabled}
                openSection={openSection}
                onOpenSectionChange={setOpenChoice}
                collapsed={collapsed}
                onCollapse={onCollapse}
                footer={recordInfo ? <RecordInfo info={recordInfo} /> : undefined}
            />
        </div>,
        target,
    );
}

type VisibleSection = {
    section: NonNullable<ILayoutSidebarRail['sections']>[number];
    timelines: { hids: string[]; only: boolean };
    /** The section holds fields: its content stays mounted while closed or collapsed. */
    keepMounted: boolean;
};

type RailSectionsProps = {
    sections: ReadonlyArray<VisibleSection>;
    slotMap: Map<string, ReactNode>;
    disabled?: boolean;
    openSection: string | null;
    onOpenSectionChange: (id: string | null) => void;
    collapsed: boolean;
    onCollapse: (collapsed: boolean) => void;
    footer: ReactNode;
};

/** The kit rail with the sections' counts: one count hook per section, so each section is an own
 *  component reporting its count up. */
function RailSections({ sections, slotMap, disabled, openSection, onOpenSectionChange, collapsed, onCollapse, footer }: RailSectionsProps): ReactElement {
    const t = useT();
    const [counts, setCounts] = useState<Record<string, number | undefined>>({});
    const reportCount = useCallback((id: string, count: number | undefined) => {
        setCounts((current) => (current[id] === count ? current : { ...current, [id]: count }));
    }, []);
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
    return (
        <>
            {sections.map(({ section, timelines }) => timelines.hids.length > 0 && (
                <SectionCount key={section.id} id={section.id} timelineHids={timelines.hids} onCount={reportCount} />
            ))}
            <SidebarRail
                className={styles.rail}
                sections={kitSections}
                openSection={openSection}
                onOpenSectionChange={onOpenSectionChange}
                collapsed={collapsed}
                onCollapse={onCollapse}
                collapseLabel={t('Collapse sidebar')}
                expandLabel={t('Expand sidebar')}
                footer={footer}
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

/** The left edge of the rail as a separator: drag it, or focus it and use the arrow keys. */
function ResizeHandle({ width, label, onChange }: { width: number; label: string; onChange: (width: number) => void }): ReactElement {
    const start = useRef<{ x: number; width: number } | null>(null);
    return (
        <div
            className={styles.handle}
            role="separator"
            aria-orientation="vertical"
            aria-label={label}
            aria-valuenow={width}
            tabIndex={0}
            onPointerDown={(event) => {
                start.current = { x: event.clientX, width };
                event.currentTarget.setPointerCapture(event.pointerId);
                event.preventDefault();
            }}
            onPointerMove={(event) => {
                if (start.current) onChange(start.current.width + (start.current.x - event.clientX));
            }}
            onPointerUp={(event) => {
                start.current = null;
                event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onPointerCancel={() => { start.current = null; }}
            onKeyDown={(event) => {
                if (event.key === 'ArrowLeft') onChange(width + KEY_STEP);
                else if (event.key === 'ArrowRight') onChange(width - KEY_STEP);
                else return;
                event.preventDefault();
            }}
        />
    );
}
