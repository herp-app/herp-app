import { SETUP_DASHBOARD_HID, SETUP_DASHBOARD_LAYOUT_HID } from 'herp-types';
import SystemConfigurationService from './SystemConfigurationService.js';

/**
 * @file The Setup dashboard as system configuration: its layout and its one placement, which
 * carries its stable id.
 */

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/**
 * The Setup dashboard — the landing page of the Setup persona (see SystemConfigurationService,
 * where that menu links here). Deliberately thin: what an installation can set up depends on the
 * apps it has, and each app brings its own group into this persona's menu. So this says where one
 * is, and stays out of the way.
 */
export default function setupDashboardConfiguration() {
    const sysConf = SystemConfigurationService.getInstance();

    sysConf.setConfiguration({
        configuration: {
            _hid: SETUP_DASHBOARD_LAYOUT_HID,
            type: 'layout',
            bundle: SYSTEM_BUNDLE,
            name: 'setupDashboardLayout',
            label: 'Setup Layout',
            root: {
                id: 'root',
                layout: 'stack',
                gap: 'xl',
                elements: [{ slot: { id: 'intro' } }],
            },
        },
        protectedFields: ['type', 'bundle', 'name'],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: SETUP_DASHBOARD_HID,
            type: 'dashboard',
            bundle: SYSTEM_BUNDLE,
            name: 'dashboardSetup',
            label: 'Setup',
            description: 'What admins set up: templates, stationery and whatever the installed apps bring along',
            layouts: [
                {
                    layout: SETUP_DASHBOARD_LAYOUT_HID,
                    slots: [
                        {
                            _hid: 'Item.6aff1499568e249aba496f62',
                            slotId: 'intro',
                            element: {
                                text: {
                                    body: '# {{translate(eyJ0ZXh0IjoiU2V0dXAiLCJyZXBsYWNlciI6e319)}}\n\n'
                                        + '{{translate(eyJ0ZXh0IjoiRXZlcnl0aGluZyB0aGUgaW5zdGFsbGVkIGFwcHMgbGV0IHlvdSBzZXQgdXAgaXMgaW4gdGhlIG1lbnUgb24gdGhlIGxlZnQsIG9uZSBncm91cCBwZXIgYXBwLiIsInJlcGxhY2VyIjp7fX0=)}}',
                                    wrapper: 'plain' as const,
                                },
                            },
                        },
                    ],
                },
            ],
        },
        protectedFields: ['type', 'bundle', 'name'],
    });
}
