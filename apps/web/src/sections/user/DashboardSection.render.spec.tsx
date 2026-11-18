import type { IDashboard, ILayoutConfiguration } from 'herp-types';
import '@testing-library/jest-dom';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '../../../test/util/test-utils';
import { TabPanelRailProvider } from '../../ui/section/PageAreaTargetContext';
import DashboardSection from './DashboardSection';

/**
 * @file Render specs of the dashboard page as a page host: inside a tab panel a dashboard layout's
 * sidebar rail sits right of the page (in the place the section offers) and its meta area in the
 * page header, like on a display page; without a tab panel around the dashboard there is no rail.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock('../../components/translation/Translation', () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// The code widgets of the system dashboards pull in the admin cards; no dashboard here has any.
// The code widget of the rail section `notes`.
vi.mock('../../components/dashboards/dashboardSlotOverrides', () => ({
    dashboardSlotOverridesOf: () => ({ notes: <span>Rail content</span> }),
}));

const DASHBOARD_HID = 'Dashboard.6a1f00000000000000000040';

/** A dashboard whose layout holds a heading in the main flow and one in the header meta line, and a
 *  sidebar rail with the section `notes`. */
const configuration = {
    _hid: DASHBOARD_HID,
    type: 'dashboard',
    bundle: '',
    name: 'board',
    label: 'Board',
    layouts: [{
        layout: {
            _hid: 'Layout.6a1f00000000000000000041', type: 'layout', bundle: '', name: 'l', label: 'l',
            root: {
                id: 'root',
                layout: 'stack',
                elements: [
                    { heading: { id: 'main', props: { text: 'Main heading', level: 3 } } },
                    { pageArea: { id: 'meta', props: { area: 'headerMeta', region: { id: 'metaRegion', layout: 'stack', elements: [
                        { heading: { id: 'metaHeading', props: { text: 'Meta heading', level: 4 } } },
                    ] } } } },
                ],
            },
            sidebarRail: { enabled: true, sections: [{ id: 'notes', label: 'Notes', icon: 'notes' }] },
        },
        slots: [],
    }] as unknown as ILayoutConfiguration[],
} as unknown as IDashboard;

vi.mock('../../utils/useConfiguration', () => ({
    default: () => ({ data: configuration }),
}));

const DASHBOARD = { name: 'board', _hid: DASHBOARD_HID, type: 'dashboard' as const, bundle: '', label: 'Board' };

/** The sidebar rail (the kit's `aside`) an element sits in, if any. */
const railOf = (element: HTMLElement) => element.closest('aside');

describe('DashboardSection page areas and sidebar rail', () => {
    it('puts the rail right of the page and the meta area into the page header', async () => {
        render(<TabPanelRailProvider><DashboardSection dashboard={DASHBOARD} /></TabPanelRailProvider>);

        await waitFor(() => expect(railOf(screen.getByText('Rail content'))).toBeTruthy());
        expect(screen.getByText('Notes')).toBeInTheDocument();
        expect(railOf(screen.getByText('Main heading'))).toBeNull();
        expect(railOf(screen.getByText('Meta heading'))).toBeNull();
    });

    it('renders no rail without a tab panel', () => {
        const { container } = render(<DashboardSection dashboard={DASHBOARD} />);

        expect(screen.queryByText('Rail content')).toBeNull();
        expect(container.querySelector('aside')).toBeNull();
        expect(screen.getByText('Main heading')).toBeInTheDocument();
    });
});
