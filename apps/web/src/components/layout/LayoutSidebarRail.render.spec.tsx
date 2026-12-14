import type { ILayoutConfiguration, ILayoutSidebarRail, ILayoutSlotMapping, LayoutField } from 'herp-types';
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '../../../test/util/test-utils';
import { getDefaultStore } from 'jotai';
import { resetUiStateAtom } from '../../app/AppContext';
import { timelineHighlightAtom, timelineHighlightRecordAtom } from '../timeline/timelineHighlight';
import Layout, { type ILayoutHostElement } from './Layout';
import { clampSidebarRailWidth, maxSidebarRailWidth } from './LayoutSidebarRail';
import { PageAreaTargetProvider, type PageAreaTargets } from '../../ui/section/PageAreaTargetContext';
import { RecordDockProvider, RecordWindow } from '../../app/modal/RecordWindow';

/**
 * @file Render specs of a layout's sidebar rail: it renders only when the layout's rail is enabled
 * and the host offers its place; a section shows the placements mapped to its slot id and is left
 * out without any (and, holding only timelines, without a record); a section of timelines carries
 * their event count; the record's created / updated lines are the footer; a rail without a section
 * to show renders nothing (designer, 2026-11-25); a rail with neither
 * renders nothing; one section is open at a time, but a section with fields stays mounted (hidden)
 * while closed or collapsed, so its fields stay registered; collapsing shows the strip and is
 * remembered per layout; the host's disabled state reaches the sections; a nested layout has no
 * rail. A section that holds only the record's workflow actions is left out while there is none to
 * start, also when the element's settings (group, excluded workflows) leave none. A jump to a timeline entry of the page's record (a mention in a comment) opens the rail on
 * the section with the timeline. The section a person opened is remembered per layout. A host that shows no page of its own
 * (the form of a kanban card) gets the page as the rail's first section, also for a layout without a
 * rail and for a form without a layout. Plus the width limits.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock('../translation/Translation', () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string, values?: Record<string, unknown>) =>
        Object.entries(values ?? {}).reduce((text, [key, value]) => text.replace(key, String(value)), input),
}));

const state = vi.hoisted(() => ({
    recordHid: '', count: undefined as number | undefined, info: undefined as object | undefined,
    /** The workflow actions of the record's entity; undefined while they load. */
    actions: undefined as undefined | Array<{ workflow: string; label: string; weight: number }>,
}));

vi.mock('../timeline/useTimeline', () => ({
    useHostRecordHid: () => state.recordHid,
    useTimelineCount: (hids: string[]) => (hids.length > 0 ? state.count : undefined),
}));

vi.mock('../timeline/LayoutTimeline', () => ({
    default: ({ configurationId }: { configurationId: string }) => <span data-testid="timeline">{configurationId}</span>,
}));

vi.mock('../workflowActions/useWorkflowActions', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../workflowActions/useWorkflowActions')>()),
    default: (recordHid: string | undefined) => ({ actions: recordHid ? state.actions : [] }),
}));

vi.mock('../workflowActions/LayoutWorkflowActions', () => ({
    default: () => <span data-testid="workflowActions">actions</span>,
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

function layoutOf(sidebarRail: ILayoutSidebarRail | undefined, slots: ILayoutSlotMapping[] = [TIMELINE_SLOT, NOTE_SLOT], hid = LAYOUT_HID): LayoutField {
    return [{
        layout: {
            _hid: hid, type: 'layout', bundle: '', name: 'l', label: 'l',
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
    state.actions = undefined;
    localStorage.clear();
    // The remembered rail state lives in app atoms: every spec starts without any.
    getDefaultStore().set(resetUiStateAtom);
    getDefaultStore().set(timelineHighlightAtom, '');
    getDefaultStore().set(timelineHighlightRecordAtom, '');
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

    it('renders nothing without any section to show, even with a record (the footer alone is no reason)', () => {
        renderLayout(layoutOf(RAIL, []));
        expect(place).toBeEmptyDOMElement();
        expect(screen.queryByTestId('recordInfo')).toBeNull();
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

    it('folds to its strip while a record column is open beside the page, and comes back after', () => {
        const page = (open: boolean) => (
            <RecordDockProvider>
                <PageAreaTargetProvider value={{ sidebarRail: place }}>
                    <Layout configuration={layoutOf(RAIL)} elements={ELEMENTS} host="form" />
                </PageAreaTargetProvider>
                <RecordWindow open={open} label="Customer" onClose={() => undefined}>form</RecordWindow>
            </RecordDockProvider>
        );
        const { rerender } = render(page(true));
        expect(place.querySelector('aside')).toHaveAttribute('data-collapsed');
        expect(screen.queryByLabelText('Expand sidebar')).toBeNull();
        rerender(page(false));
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

describe('LayoutSidebarRail section of workflow actions', () => {
    const ACTIONS_RAIL: ILayoutSidebarRail = {
        enabled: true,
        sections: [{ id: 'actions', label: 'Actions', icon: 'bolt' }, { id: 'timeline', label: 'Activity', icon: 'history' }],
    };
    const ACTIONS_SLOT = { slotId: 'actions', element: { workflowActions: {} } } as ILayoutSlotMapping;
    const ACTIONS_LAYOUT_HID = 'Layout.6a1f00000000000000000080';
    const actionsLayout = () => layoutOf(ACTIONS_RAIL, [ACTIONS_SLOT, TIMELINE_SLOT], ACTIONS_LAYOUT_HID);
    const ONE = [{ workflow: 'Workflow.6a1f00000000000000000081', label: 'Create offer', weight: 0 }];

    it('shows the section with the element while the record has workflow actions', () => {
        state.actions = ONE;
        renderLayout(actionsLayout());
        expect(place).toHaveTextContent('Actions');
        expect(place).toContainElement(screen.getByTestId('workflowActions'));
    });

    it('leaves the section out while there is no workflow action to start', () => {
        state.actions = [];
        renderLayout(actionsLayout());
        expect(place).not.toHaveTextContent('Actions');
        // The next section is the first one now, and open.
        expect(place).toContainElement(screen.getByTestId('timeline'));
    });

    it('leaves the section out when the element\'s settings leave no action', () => {
        state.actions = ONE;
        const filtered = { slotId: 'actions', element: { workflowActions: { group: 'Production' } } } as ILayoutSlotMapping;
        renderLayout(layoutOf(ACTIONS_RAIL, [filtered, TIMELINE_SLOT], ACTIONS_LAYOUT_HID));
        expect(place).not.toHaveTextContent('Actions');
    });

    it('leaves the section out without a record', () => {
        state.recordHid = '';
        state.actions = ONE;
        renderLayout(layoutOf(ACTIONS_RAIL, [ACTIONS_SLOT, NOTE_SLOT], ACTIONS_LAYOUT_HID));
        expect(place).not.toHaveTextContent('Actions');
    });

    it('keeps the section while the list still loads, so the rail does not jump', () => {
        state.actions = undefined;
        renderLayout(actionsLayout());
        expect(place).toHaveTextContent('Actions');
    });

    it('keeps a section that holds something else beside the workflow actions', () => {
        state.actions = [];
        renderLayout(layoutOf(ACTIONS_RAIL, [ACTIONS_SLOT, { slotId: 'actions', element: { field: { fieldReference: NOTE_HID } } }, TIMELINE_SLOT], ACTIONS_LAYOUT_HID));
        expect(place).toHaveTextContent('Actions');
    });
});

describe('LayoutSidebarRail jump to a timeline entry', () => {
    const COMMENT_HID = 'Content__system__comments.6a1f00000000000000000090';
    const JUMP_LAYOUT_HID = 'Layout.6a1f00000000000000000091';
    const jumpLayout = () => layoutOf(RAIL, undefined, JUMP_LAYOUT_HID);
    /** What "Go to mention" does before it opens the record. */
    const jumpTo = (record: string) => act(() => {
        getDefaultStore().set(timelineHighlightRecordAtom, record);
        getDefaultStore().set(timelineHighlightAtom, COMMENT_HID);
    });

    it('opens the section with the timeline although the person left another section open', () => {
        renderLayout(jumpLayout());
        act(() => { fireEvent.click(screen.getByText('Notes')); });
        expect(screen.queryByTestId('timeline')).toBeNull();
        jumpTo(RECORD_HID);
        expect(place).toContainElement(screen.getByTestId('timeline'));
    });

    it('opens the collapsed rail on the section with the timeline', () => {
        renderLayout(jumpLayout());
        act(() => { fireEvent.click(screen.getByLabelText('Collapse sidebar')); });
        expect(place.querySelector('aside')).toHaveAttribute('data-collapsed');
        jumpTo(RECORD_HID);
        expect(place.querySelector('aside')).not.toHaveAttribute('data-collapsed');
        expect(place).toContainElement(screen.getByTestId('timeline'));
    });

    it('opens it right away when the page is opened by the jump', () => {
        const first = renderLayout(jumpLayout());
        act(() => { fireEvent.click(screen.getByText('Notes')); });
        first.unmount();
        jumpTo(RECORD_HID);
        renderLayout(jumpLayout());
        expect(place).toContainElement(screen.getByTestId('timeline'));
    });

    it('leaves the rail of another record alone', () => {
        renderLayout(jumpLayout());
        act(() => { fireEvent.click(screen.getByText('Notes')); });
        jumpTo('Content__a__b.6a1f00000000000000000099');
        expect(screen.queryByTestId('timeline')).toBeNull();
        expect(screen.getByTestId('note').closest('[hidden]')).toBeNull();
    });
});

describe('LayoutSidebarRail open section', () => {
    const OTHER_LAYOUT_HID = 'Layout.6a1f00000000000000000060';

    it('remembers the section a person opened, per layout', () => {
        const first = renderLayout(layoutOf(RAIL));
        act(() => { fireEvent.click(screen.getByText('Notes')); });
        first.unmount();

        const again = renderLayout(layoutOf(RAIL));
        expect(screen.getByTestId('note').closest('[hidden]')).toBeNull();
        expect(screen.queryByTestId('timeline')).toBeNull();
        const stored = JSON.parse(localStorage.getItem('ui') ?? '{}') as { ui?: { sidebarRailOpenSection?: Record<string, string | null> } };
        expect(stored.ui?.sidebarRailOpenSection?.[LAYOUT_HID]).toBe('notes');
        again.unmount();

        // Another layout still opens its first section.
        renderLayout(layoutOf(RAIL, undefined, OTHER_LAYOUT_HID));
        expect(place).toContainElement(screen.getByTestId('timeline'));
    });

    it('remembers that a person closed every section', () => {
        const first = renderLayout(layoutOf(RAIL));
        act(() => { fireEvent.click(screen.getByText('Activity')); });
        expect(screen.queryByTestId('timeline')).toBeNull();
        first.unmount();
        renderLayout(layoutOf(RAIL));
        expect(screen.queryByTestId('timeline')).toBeNull();
        expect(screen.getByTestId('note').closest('[hidden]')).not.toBeNull();
    });

    it('opens the first section while the remembered one is not there, and the remembered one again once it is back', () => {
        const first = renderLayout(layoutOf(RAIL));
        act(() => { fireEvent.click(screen.getByText('Notes')); });
        first.unmount();
        // The notes section has no placement here: the first section opens.
        const without = renderLayout(layoutOf(RAIL, [TIMELINE_SLOT]));
        expect(place).toContainElement(screen.getByTestId('timeline'));
        without.unmount();
        renderLayout(layoutOf(RAIL));
        expect(screen.getByTestId('note').closest('[hidden]')).toBeNull();
    });
});

describe('LayoutSidebarRail with the page as its first section', () => {
    const PAGE = { storageKey: 'Form.6a1f00000000000000000070', title: 'Edit', icon: 'edit', header: <span data-testid="pageHeader">saved</span> };
    const railPage = (): PageAreaTargets => ({ sidebarRail: place, railPage: PAGE });
    /** The titles of the rail's sections, in order (a heading also holds its icon names and its count). */
    const sectionTitles = () => Array.from(place.querySelectorAll('h3'))
        .map((heading) => ['Edit', 'Activity', 'Notes', 'Unused'].find((title) => heading.textContent?.includes(title)));

    it('shows the page in the rail as the first, open section with the host header on top; nothing stays inline', () => {
        renderLayout(layoutOf(RAIL), railPage());
        expect(place).toContainElement(screen.getByTestId('main'));
        expect(screen.getByTestId('host')).not.toContainElement(screen.getByTestId('main'));
        expect(screen.getByTestId('main').closest('[hidden]')).toBeNull();
        expect(place).toContainElement(screen.getByTestId('pageHeader'));
        expect(sectionTitles()).toEqual(['Edit', 'Activity', 'Notes']);
        // The layout's own sections are closed: the timeline is not loaded.
        expect(screen.queryByTestId('timeline')).toBeNull();
    });

    it("puts the host's action in the header of the page's section, beside its title", () => {
        renderLayout(layoutOf(RAIL), { sidebarRail: place, railPage: { ...PAGE, action: <button type="button" data-testid="pageAction">more</button> } });
        const action = screen.getByTestId('pageAction');
        const headings = Array.from(place.querySelectorAll('h3'));
        expect(headings[0]).toContainElement(action);
        expect(action.parentElement?.closest('button')).toBeNull();
        // The other sections have none.
        expect(headings[1].querySelectorAll('button')).toHaveLength(1);
    });

    it('keeps the page mounted while another section is open', () => {
        renderLayout(layoutOf(RAIL), railPage());
        const main = screen.getByTestId('main');
        act(() => { fireEvent.click(screen.getByText('Activity')); });
        expect(place).toContainElement(screen.getByTestId('timeline'));
        expect(screen.getByTestId('main')).toBe(main);
        expect(main.closest('[hidden]')).not.toBeNull();
    });

    it('shows the page as the only section of a layout without a rail or with its rail switched off', () => {
        const none = renderLayout(layoutOf(undefined), railPage());
        expect(place).toContainElement(screen.getByTestId('main'));
        expect(sectionTitles()).toEqual(['Edit']);
        none.unmount();
        renderLayout(layoutOf({ ...RAIL, enabled: false }), railPage());
        expect(place).toContainElement(screen.getByTestId('main'));
        expect(sectionTitles()).toEqual(['Edit']);
    });

    it('shows the fields of a host without a layout as the page section', () => {
        renderLayout([], railPage());
        expect(place).toContainElement(screen.getByTestId('main'));
        expect(place).toContainElement(screen.getByTestId('pageHeader'));
        expect(sectionTitles()).toEqual(['Edit']);
    });

    it('renders the page inline as before while the host offers no rail place', () => {
        renderLayout(layoutOf(RAIL), { railPage: PAGE });
        expect(screen.getByTestId('host')).toContainElement(screen.getByTestId('main'));
        expect(place).toBeEmptyDOMElement();
    });

    it('remembers the open section under the layout, as on a page', () => {
        const first = renderLayout(layoutOf(RAIL), railPage());
        act(() => { fireEvent.click(screen.getByText('Activity')); });
        first.unmount();
        renderLayout(layoutOf(RAIL), railPage());
        expect(place).toContainElement(screen.getByTestId('timeline'));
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
