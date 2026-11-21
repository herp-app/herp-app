import type { ILayoutConfiguration, ILayoutSidebarRail, ILayoutSlotMapping, LayoutField } from 'herp-types';
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '../../../test/util/test-utils';
import Layout, { type ILayoutHostElement } from './Layout';
import { clampSidebarRailWidth, maxSidebarRailWidth } from './LayoutSidebarRail';
import { PageAreaTargetProvider, type PageAreaTargets } from '../../ui/section/PageAreaTargetContext';

/**
 * @file Render specs of a layout's sidebar rail: it renders only when the layout's rail is enabled
 * and the host offers its place; a section shows the placements mapped to its slot id and is left
 * out without any (and, holding only timelines, without a record); a section of timelines carries
 * their event count; the record's created / updated lines are the footer; a rail with neither
 * renders nothing; one section is open at a time, but a section with fields stays mounted (hidden)
 * while closed or collapsed, so its fields stay registered; collapsing shows the strip and is
 * remembered per layout; the host's disabled state reaches the sections; a nested layout has no
 * rail. Plus the width limits.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock('../translation/Translation', () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string, values?: Record<string, unknown>) =>
        Object.entries(values ?? {}).reduce((text, [key, value]) => text.replace(key, String(value)), input),
}));

const state = vi.hoisted(() => ({ recordHid: '', count: undefined as number | undefined, info: undefined as object | undefined }));

vi.mock('../timeline/useTimeline', () => ({
    useHostRecordHid: () => state.recordHid,
    useTimelineCount: (hids: string[]) => (hids.length > 0 ? state.count : undefined),
}));

vi.mock('../timeline/LayoutTimeline', () => ({
    default: ({ configurationId }: { configurationId: string }) => <span data-testid="timeline">{configurationId}</span>,
}));

vi.mock('../recordInfo/RecordInfo', () => ({
    default: () => <span data-testid="recordInfo">Updated</span>,
    useRecordInfo: (hid: string | undefined) => (hid ? state.info : undefined),
}));

const LAYOUT_HID = 'Layout.6a1f00000000000000000050';
const RECORD_HID = 'Content__a__b.6a1f00000000000000000051';
const TIMELINE_HID = 'Timeline.6a1f00000000000000000052';
const FIELD_HID = 'Field__string.6a1f00000000000000000053';
const NOTE_HID = 'Field__string.6a1f00000000000000000054';

const RAIL: ILayoutSidebarRail = {
    enabled: true,
    sections: [
        { id: 'timeline', label: 'Activity', icon: 'history' },
        { id: 'notes', label: 'Notes' },
        { id: 'unused', label: 'Unused' },
    ],
};

const TIMELINE_SLOT: ILayoutSlotMapping = { slotId: 'timeline', element: { timeline: { timelineReference: TIMELINE_HID } } };
const NOTE_SLOT: ILayoutSlotMapping = { slotId: 'notes', element: { field: { fieldReference: NOTE_HID } } };

function layoutOf(sidebarRail: ILayoutSidebarRail | undefined, slots: ILayoutSlotMapping[] = [TIMELINE_SLOT, NOTE_SLOT]): LayoutField {
    return [{
        layout: {
            _hid: LAYOUT_HID, type: 'layout', bundle: '', name: 'l', label: 'l',
            root: { id: 'root', layout: 'stack', elements: [{ slot: { id: 'main' } }] },
            ...(sidebarRail ? { sidebarRail } : {}),
        },
        slots: [{ slotId: 'main', element: { field: { fieldReference: FIELD_HID } } }, ...slots],
    } as unknown as ILayoutConfiguration];
}

const ELEMENTS: ILayoutHostElement[] = [
    { hid: FIELD_HID, key: 'main', component: <span data-testid="main">main</span> },
    { hid: NOTE_HID, key: 'note', component: <input data-testid="note" /> },
];

let place: HTMLElement;

beforeEach(() => {
    state.recordHid = RECORD_HID;
    state.count = 3;
    state.info = { updatedAt: new Date() };
    localStorage.clear();
    place = document.createElement('div');
    document.body.appendChild(place);
});

afterEach(() => {
    place.remove();
});

function renderLayout(configuration: LayoutField, targets: PageAreaTargets | null = { sidebarRail: place }) {
    return render(
        <div data-testid="host">
            <PageAreaTargetProvider value={targets}>
                <Layout configuration={configuration} elements={ELEMENTS} host="form" />
            </PageAreaTargetProvider>
        </div>,
    );
}

describe('LayoutSidebarRail', () => {
    it('renders the rail in the place the host offers, the page stays where it is', () => {
        renderLayout(layoutOf(RAIL));
        expect(place.querySelector('aside')).not.toBeNull();
        expect(place).toHaveTextContent('Activity');
        expect(screen.getByTestId('host')).toContainElement(screen.getByTestId('main'));
        expect(place).not.toContainElement(screen.getByTestId('main'));
    });

    it('opens the first section, shows its placements and the count of its timelines', () => {
        renderLayout(layoutOf(RAIL));
        expect(place).toContainElement(screen.getByTestId('timeline'));
        expect(screen.getByTestId('timeline')).toHaveTextContent(TIMELINE_HID);
        expect(screen.getByLabelText('3 entries')).toHaveTextContent('3');
        // Only one section is open at a time; the closed one with a field stays mounted, hidden.
        expect(screen.getByTestId('note').closest('[hidden]')).not.toBeNull();
        act(() => { fireEvent.click(screen.getByText('Notes')); });
        expect(place).toContainElement(screen.getByTestId('note'));
        expect(screen.getByTestId('note').closest('[hidden]')).toBeNull();
        // A closed section without fields (the timeline) is unmounted.
        expect(screen.queryByTestId('timeline')).toBeNull();
    });

    it('leaves a section without placements out', () => {
        renderLayout(layoutOf(RAIL));
        expect(place).not.toHaveTextContent('Unused');
    });

    it('leaves a section of timelines out without a record, and the footer too', () => {
        state.recordHid = '';
        renderLayout(layoutOf(RAIL));
        expect(place).not.toHaveTextContent('Activity');
        expect(place).toHaveTextContent('Notes');
        expect(screen.queryByTestId('recordInfo')).toBeNull();
    });

    it('shows the record info as the footer, also without any section', () => {
        renderLayout(layoutOf(RAIL, []));
        expect(place).toContainElement(screen.getByTestId('recordInfo'));
        expect(place).not.toHaveTextContent('Activity');
    });

    it('renders nothing with neither a section nor a record', () => {
        state.recordHid = '';
        renderLayout(layoutOf(RAIL, []));
        expect(place).toBeEmptyDOMElement();
    });

    it('renders nothing for a rail that is switched off or missing, and without a place', () => {
        renderLayout(layoutOf({ ...RAIL, enabled: false }));
        expect(place).toBeEmptyDOMElement();
        renderLayout(layoutOf(undefined));
        expect(place).toBeEmptyDOMElement();
        renderLayout(layoutOf(RAIL), null);
        expect(place).toBeEmptyDOMElement();
        expect(screen.queryByTestId('timeline')).toBeNull();
    });

    it('collapses to the strip and remembers it for the layout', () => {
        const first = renderLayout(layoutOf(RAIL));
        act(() => { fireEvent.click(screen.getByLabelText('Collapse sidebar')); });
        expect(place.querySelector('aside')).toHaveAttribute('data-collapsed');
        expect(screen.queryByTestId('timeline')).toBeNull();
        first.unmount();
        renderLayout(layoutOf(RAIL));
        expect(place.querySelector('aside')).toHaveAttribute('data-collapsed');
        act(() => { fireEvent.click(screen.getByLabelText('Expand sidebar')); });
        expect(place.querySelector('aside')).not.toHaveAttribute('data-collapsed');
    });

    it('keeps a section with fields mounted while collapsed, the timeline not', () => {
        renderLayout(layoutOf(RAIL));
        const note = screen.getByTestId('note');
        act(() => { fireEvent.click(screen.getByLabelText('Collapse sidebar')); });
        expect(screen.getByTestId('note')).toBe(note);
        expect(screen.queryByTestId('timeline')).toBeNull();
        act(() => { fireEvent.click(screen.getByLabelText('Expand sidebar')); });
        // The same element: it did not mount again.
        expect(screen.getByTestId('note')).toBe(note);
    });

    it('disables the controls of its sections together with the host', () => {
        renderLayout(layoutOf(RAIL, [NOTE_SLOT]), { sidebarRail: place, disabled: true });
        expect(screen.getByTestId('note')).toBeDisabled();
    });
});

describe('sidebar rail width', () => {
    it('is at most half of the tab and leaves the page 480px', () => {
        expect(maxSidebarRailWidth(1600)).toBe(800);
        expect(maxSidebarRailWidth(900)).toBe(420);
        expect(maxSidebarRailWidth(600)).toBe(280);
    });

    it('clamps a width to the limits of the tab', () => {
        expect(clampSidebarRailWidth(360, 1600)).toBe(360);
        expect(clampSidebarRailWidth(2000, 1600)).toBe(800);
        expect(clampSidebarRailWidth(100, 1600)).toBe(280);
        expect(clampSidebarRailWidth(500, undefined)).toBe(500);
    });
});
