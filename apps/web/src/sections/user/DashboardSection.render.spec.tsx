import type { IDashboard, ILayoutConfiguration } from 'herp-types';
import '@testing-library/jest-dom';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '../../../test/util/test-utils';
import { PanelRailTargetProvider } from '../../ui/section/PageAreaTargetContext';
import DashboardSection from './DashboardSection';

/**
 * @file Render specs of the dashboard page as a page host: a dashboard layout's page areas land in
 * the panel's rail and in the page header like on a display page, and render inline without a tab
 * panel around the dashboard.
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

const targets: HTMLElement[] = [];

afterEach(() => {
    for (const target of targets.splice(0)) target.remove();
});

/** A rail target attached to the document. */
function makeRail(): HTMLElement {
    const target = document.createElement('div');
    document.body.appendChild(target);
    targets.push(target);
    return target;
}

describe('DashboardSection page areas', () => {
    it('portals the rail into the panel rail and the meta area into the page header', () => {
        const rail = makeRail();
        render(<PanelRailTargetProvider container={rail}><DashboardSection dashboard={DASHBOARD} /></PanelRailTargetProvider>);

        expect(rail).toContainElement(screen.getByText('Rail heading'));
        expect(rail).not.toContainElement(screen.getByText('Main heading'));
        expect(rail).not.toContainElement(screen.getByText('Meta heading'));
        expect(screen.getByText('Meta heading')).toBeInTheDocument();
    });

    it('renders the rail inline without a tab panel', () => {
        const { container } = render(<DashboardSection dashboard={DASHBOARD} />);

        expect(container).toContainElement(screen.getByText('Rail heading'));
        expect(container).toContainElement(screen.getByText('Main heading'));
    });
});
