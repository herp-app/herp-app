import { SYSTEM_DASHBOARD_HID, SYSTEM_MENU_HID } from 'herp-types';
import SystemConfigurationService from '../configurations/SystemConfigurationService.js';

/**
 * @file The System Manager as code-registered system configuration: its dashboard, layout and
 * admin menu.
 */

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** The layout the System dashboard mounts — a code-registered system configuration like the
 *  dashboard itself, so the pair exists on every instance without any yml. */
const SYSTEM_DASHBOARD_LAYOUT_HID = 'Layout.6b0000000000000000000202';

/**
 * The System Manager, declared entirely as system configuration: a dashboard, its layout, and
 * the admin menu that opens it.
 *
 * The dashboard ships with EMPTY placements on purpose. What it shows today (the core's version
 * and update state, the endpoints, the search index, Cloud Connect, the counters, the secret store) is code — the
 * web overrides the `core`, `actions`, `search`, `cloud`, `counters` and `secrets` slots with its widgets, the same slot-override
 * mechanism the apps list uses for its cards. What it shows tomorrow is configuration: the
 * layout carries spare slots (`left`, `right`), and the dashboard being a
 * real dashboard means the designer can place views, displays and metrics into them the normal
 * herp way — no new surface to invent when the next system function arrives.
 *
 * The menu is a plain dashboard link, served over /menus and populated by the resolver like any
 * other; only its "Logs" child stays a web-side admin item, because the log viewer is an admin
 * route the menu system cannot express.
 */
export default function systemDashboardConfiguration() {
    const sysConf = SystemConfigurationService.getInstance();

    sysConf.setConfiguration({
        configuration: {
            _hid: SYSTEM_DASHBOARD_LAYOUT_HID,
            type: 'layout',
            bundle: SYSTEM_BUNDLE,
            name: 'systemDashboardLayout',
            label: 'System Layout',
            root: {
                id: 'root',
                // Three equal columns: the code-owned widgets (core version/update state, the
                // endpoint card, the search-index card) fill the first row, and the Cloud Connect
                // card opens the second. Room to grow in the rest — `left`/`right` flow in after
                // it; placements land in them via the designer, as configuration. The `cloud` slot
                // exists whether or not `cloud.enabled` is on: with it off the card renders
                // nothing, so the layout does not change with a server setting.
                layout: 'grid',
                columns: [{ span: 4 }, { span: 4 }, { span: 4 }],
                gap: 'md',
                elements: [
                    { slot: { id: 'core' } },
                    { slot: { id: 'actions' } },
                    { slot: { id: 'search' } },
                    { slot: { id: 'cloud' } },
                    { slot: { id: 'counters' } },
                    { slot: { id: 'secrets' } },
                    { slot: { id: 'left' } },
                    { slot: { id: 'right' } },
                ],
            },
        },
        protectedFields: [
            'type',
            'bundle',
            'name',
        ],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: SYSTEM_DASHBOARD_HID,
            type: 'dashboard',
            bundle: SYSTEM_BUNDLE,
            name: 'systemDashboard',
            label: 'System',
            description: 'This herp instance — version, updates, and system state',
            layouts: [
                {
                    layout: SYSTEM_DASHBOARD_LAYOUT_HID,
                    // The schema demands at least one placement. This one is honest twice over:
                    // in the designer it says what the slot is, and at runtime the web's code
                    // override replaces it with the actual core widget.
                    slots: [
                        {
                            _hid: 'Item.6aff1499745f5d6a9ed54754',
                            slotId: 'core',
                            element: {
                                text: {
                                    body: 'The core status widget renders here — provided by herp.',
                                    wrapper: 'plain',
                                },
                            },
                        },
                    ],
                },
            ],
        },
        protectedFields: [
            'type',
            'bundle',
            'name',
        ],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: SYSTEM_MENU_HID,
            type: 'menu',
            bundle: SYSTEM_BUNDLE,
            label: 'System',
            name: 'system',
            icon: 'monitor_heart',
            // The web-side "Integration" admin group — where the System Logs entry used to sit;
            // the sidebar tree is the merged view, so an api menu may hang under a static parent.
            parent: 'Menu.639830ae97358f8ef3d26835',
            weight: 90,
            action: {
                link: SYSTEM_DASHBOARD_HID,
            },
        },
        protectedFields: [
            'type',
            'bundle',
            'name',
            'link',
        ],
    });
}
