import type { IDashboard, ILayoutConfiguration } from 'herp-types';
import '@testing-library/jest-dom';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '../../../test/util/test-utils';
import { TabPanelRailProvider } from '../../ui/section/PageAreaTargetContext';
import DashboardSection from './DashboardSection';

/**
 * @file Render specs of the dashboard page as a page host: inside a tab panel a dashboard layout's
 * rail page area lands in the page's right sidebar (the resizable `SidebarRight`, opened because it
 * shows something) and its meta area in the page header, like on a display page; without a tab
 * panel around the dashboard there is no sidebar and the rail renders inline.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock('../../components/translation/Translation', () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// The code widgets of the system dashboards pull in the admin cards; no dashboard here has any.
vi.mock('../../components/dashboards/dashboardSlotOverrides', () => ({
    dashboardSlotOverridesOf: () => undefined,
}));

const DASHBOARD_HID = 'Dashboard.6a1f00000000000000000040';

/** A dashboard whose layout holds a heading in the main flow, one in the rail and one in the header meta line. */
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
                    { pageArea: { id: 'rail', props: { area: 'rail', region: { id: 'railRegion', layout: 'stack', elements: [
                        { heading: { id: 'railHeading', props: { text: 'Rail heading', level: 3 } } },
                    ] } } } },
                    { pageArea: { id: 'meta', props: { area: 'headerMeta', region: { id: 'metaRegion', layout: 'stack', elements: [
                        { heading: { id: 'metaHeading', props: { text: 'Meta heading', level: 4 } } },
                    ] } } } },
                ],
            },
        },
        slots: [],
    }] as unknown as ILayoutConfiguration[],
} as unknown as IDashboard;

vi.mock('../../utils/useConfiguration', () => ({
    default: () => ({ data: configuration }),
}));

const DASHBOARD = { name: 'board', _hid: DASHBOARD_HID, type: 'dashboard' as const, bundle: '', label: 'Board' };

/** The right sidebar (MUI drawer paper of `SidebarRight`) an element sits in, if any. */
const sidebarOf = (element: HTMLElement) => element.closest('.MuiDrawer-paper');

describe('DashboardSection page areas', () => {
    it('puts the rail into the page sidebar and the meta area into the page header', async () => {
        render(<TabPanelRailProvider><DashboardSection dashboard={DASHBOARD} /></TabPanelRailProvider>);

        await waitFor(() => expect(sidebarOf(screen.getByText('Rail heading'))).toBeTruthy());
        expect(sidebarOf(screen.getByText('Main heading'))).toBeNull();
        expect(sidebarOf(screen.getByText('Meta heading'))).toBeNull();
        // The sidebar opens because the rail shows something (persistent drawer: open = visible).
        await waitFor(() => expect(sidebarOf(screen.getByText('Rail heading'))).toBeVisible());
    });

    it('renders the rail inline without a tab panel', () => {
        const { container } = render(<DashboardSection dashboard={DASHBOARD} />);

        expect(container).toContainElement(screen.getByText('Rail heading'));
        expect(sidebarOf(screen.getByText('Rail heading'))).toBeNull();
        expect(container.querySelector('.MuiDrawer-paper')).toBeNull();
    });
});
