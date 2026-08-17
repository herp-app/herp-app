import { HOME_DASHBOARD_HID, HOME_DASHBOARD_LAYOUT_HID } from 'herp-types';
import SystemConfigurationService from '../configurations/SystemConfigurationService.js';

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/**
 * The Home dashboard — the default landing page the "Home" menu points to (see
 * SystemConfigurationService, where that menu links here). Declared entirely as system
 * configuration so it ships by default and an installation can override it like any other config.
 *
 * A time-of-day greeting sits on top (four placements into the same `left` slot, each gated by the
 * current hour), and the two built-in activity views — Latest changes and Latest comments — sit
 * side by side in a two-column grid. Nothing new is contributed: both views are existing system
 * configurations (VersionSystemConfigurations / CommentSystemConfigurations); this only arranges
 * them into a dashboard.
 */
export default function homeDashboardConfiguration() {
    const sysConf = SystemConfigurationService.getInstance();

    // Layout: greeting on top, then a 2-column grid with one activity card per column.
    sysConf.setConfiguration({
        configuration: {
            _hid: HOME_DASHBOARD_LAYOUT_HID,
            type: 'layout',
            bundle: SYSTEM_BUNDLE,
            name: 'homeDashboardLayout',
            label: 'Home Layout',
            root: {
                id: 'root',
                layout: 'stack',
                gap: 'xl',
                elements: [
                    { slot: { id: 'left' } },
                    {
                        region: {
                            id: 'homeGrid',
                            layout: 'grid',
                            columns: [{ span: 6 }, { span: 6 }],
                            gap: 'xl',
                            elements: [
                                activityCard('latestChangesCard', 'Latest changes', 'latest-changes'),
                                activityCard('latestCommentsCard', 'Latest comments', 'latest-comments'),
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
            _hid: HOME_DASHBOARD_HID,
            type: 'dashboard',
            bundle: SYSTEM_BUNDLE,
            name: 'dashboardHome',
            label: 'Home',
            description: 'Home Dashboard',
            layouts: [
                {
                    layout: HOME_DASHBOARD_LAYOUT_HID,
                    slots: [
                        // Time-of-day greeting: "<greeting> <user's real name>", gated by the hour.
                        greeting('eyJ0ZXh0IjoiSGVsbG8iLCJyZXBsYWNlciI6e319', '{"_hid":"","fields":{"ctx_currentHour":{"$gt":1,"$lte":7}}}'),
                        greeting('eyJ0ZXh0IjoiR29vZCBNb3JuaW5nIiwicmVwbGFjZXIiOnt9fQ==', '{"_hid":"","fields":{"ctx_currentHour":{"$gt":7,"$lt":12}}}'),
                        greeting('eyJ0ZXh0IjoiR29vZCBhZnRlcm5vb24iLCJyZXBsYWNlciI6e319', '{"_hid":"","fields":{"ctx_currentHour":{"$gt":12,"$lte":16}}}'),
                        greeting('eyJ0ZXh0IjoiR29vZCBldmVuaW5nIiwicmVwbGFjZXIiOnt9fQ==', '{"_hid":"","fields":{"ctx_currentHour":{"$gt":16,"$lte":1}}}'),
                        { slotId: 'latest-changes', element: { view: { viewReference: sysConf.getHid('view', 'system', 'latestChanges') } } },
                        { slotId: 'latest-comments', element: { view: { viewReference: sysConf.getHid('view', 'system', 'latestComments') } } },
                    ],
                },
            ],
        },
        protectedFields: ['type', 'bundle', 'name'],
    });
}

/** One activity card: a titled `card` fieldset wrapping a single embedded-view slot. */
function activityCard(id: string, label: string, slotId: string) {
    return {
        fieldset: {
            id,
            props: {
                label,
                variant: 'card' as const,
                labelVariant: 'h5' as const,
                collapsible: true,
                defaultOpen: true,
                hideToggleIcon: false,
                region: {
                    id: `${id}Region`,
                    layout: 'stack' as const,
                    gap: 'sm' as const,
                    elements: [{ slot: { id: slotId } }],
                },
            },
        },
    };
}

/** A greeting placement into the `left` slot: a plain markdown heading with a translate pill and
 *  the current user's name, gated by an hour-range filter. */
function greeting(translateBase64: string, filter: string) {
    return {
        slotId: 'left',
        element: {
            text: {
                body: `# {{translate(${translateBase64})}} {{context(currentUser:/realName;)}}`,
                wrapper: 'plain' as const,
            },
        },
        condition: { filter },
    };
}
