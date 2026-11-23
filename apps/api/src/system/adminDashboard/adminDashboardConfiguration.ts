import { ADMIN_DASHBOARD_HID, ADMIN_DASHBOARD_LAYOUT_HID } from 'herp-types';
import SystemConfigurationService from '../configurations/SystemConfigurationService.js';

/**
 * @file The Admin Overview dashboard as system configuration: its layout and the onboarding
 * placement, which carries its stable id.
 */

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/**
 * The Admin Overview — the admin landing page, declared entirely as system configuration: a
 * layout, the dashboard, and the rewired "Administration" menu link (see
 * SystemConfigurationService, where the admin menu now points here instead of the old custom
 * "Welcome" page).
 *
 * The dashboard is an OVERVIEW: every tile shows a compact count / status with a cross-link into
 * the matching admin area, never an embedded management list. One tile is pure configuration —
 * the onboarding help text (markdown with menu-link cross-references). The live tiles (KPIs,
 * services & health, app updates, quick-lists, broadcast) are web code widgets contributed as
 * slot overrides keyed by ADMIN_DASHBOARD_HID (see dashboardSlotOverrides) — the same mechanism
 * the System dashboard's cards use.
 */
export default function adminDashboardConfiguration() {
    const sysConf = SystemConfigurationService.getInstance();

    // Layout: three independent columns (designer, 2026-11-19): each column is a stack, so a card
    // sits right under the one above it whatever its height (no row gaps, the Pinterest look).
    // The slots are spread so the columns come out about equally long: the long tiles
    // (onboarding, apps) open the first two columns. Config tiles are fieldset "card" wrappers so
    // they carry a title; the code-owned tiles are bare slots — their override component brings
    // its own card. Longer tiles are collapsible.
    sysConf.setConfiguration({
        configuration: {
            _hid: ADMIN_DASHBOARD_LAYOUT_HID,
            type: 'layout',
            bundle: SYSTEM_BUNDLE,
            name: 'adminDashboardLayout',
            label: 'Admin Overview Layout',
            root: {
                id: 'root',
                layout: 'grid',
                columns: [{ span: 4 }, { span: 4 }, { span: 4 }],
                gap: 'md',
                elements: [
                    {
                        region: {
                            id: 'column-1',
                            layout: 'stack',
                            gap: 'md',
                            elements: [
                                // Onboarding tile — bare slot, overridden by a web widget (its
                                // cross-links target web-side admin menus, which the config
                                // `menuLink` cannot reach).
                                { slot: { id: 'onboarding' } },
                                { slot: { id: 'openTasks' } },
                                { slot: { id: 'notificationBroadcast' } },
                            ],
                        },
                    },
                    {
                        region: {
                            id: 'column-2',
                            layout: 'stack',
                            gap: 'md',
                            elements: [
                                // Code tiles — bare slots, overridden by web widgets.
                                { slot: { id: 'installKpi' } },
                                { slot: { id: 'servicesHealth' } },
                                { slot: { id: 'workflowJobs' } },
                            ],
                        },
                    },
                    {
                        region: {
                            id: 'column-3',
                            layout: 'stack',
                            gap: 'md',
                            elements: [
                                { slot: { id: 'systemVersion' } },
                                { slot: { id: 'appUpdates' } },
                                { slot: { id: 'latestLogs' } },
                            ],
                        },
                    },
                ],
            },
        },
        protectedFields: ['type', 'bundle', 'name'],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: ADMIN_DASHBOARD_HID,
            type: 'dashboard',
            bundle: SYSTEM_BUNDLE,
            name: 'adminDashboard',
            label: 'Administration',
            description: 'Overview of this herp installation — structure, users, services and system state',
            layouts: [
                {
                    layout: ADMIN_DASHBOARD_LAYOUT_HID,
                    // The schema requires at least one placement; the onboarding slot carries an
                    // honest text placeholder that the web onboarding widget overrides.
                    slots: [
                        {
                            _hid: 'Item.6aff14990ab76608d8d5c856',
                            slotId: 'onboarding',
                            element: { text: { body: ONBOARDING_PLACEHOLDER, wrapper: 'plain' } },
                        },
                    ],
                },
            ],
        },
        protectedFields: ['type', 'bundle', 'name'],
    });
}

/** Fallback text if the web onboarding widget is ever missing — the real tile (with working
 *  cross-links into the web-side admin menus) is AdminOnboardingCard. */
const ONBOARDING_PLACEHOLDER = 'Build your first data structure: create a bundle, add an entity with a form, add a view, then wire a menu.';
