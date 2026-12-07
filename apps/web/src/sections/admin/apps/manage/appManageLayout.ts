import type { IApp, IAppCapabilities, IAppDocs, ILayoutConfiguration, ILayoutElement } from "herp-types";

/**
 * @file The layout of the page of one app, built in code like the app card in AppsTableView. The
 * left column (4 of 12) holds the general card, the lifecycle and, for an installed app, the tasks.
 * The right column (8 of 12) holds the tabs. The page fills the slots with slotOverrides.
 *
 * The tabs are situational and are worked out from the app record, its docs and whether the page
 * shows the features, after every change: Info is always there, Features right after it when the
 * page shows the features of the package (the page decides that, see AppManage.tsx),
 * Documentation only when the app ships a docs folder with an `index.md`, Configuration only for
 * an installed app with a settings schema and a viewer who holds App settings, and Container log
 * only for an app the core runs that has a container and a viewer who holds App logs.
 * Only the open tab is mounted (`onlyActivePanel`), so a closed tab does not keep working (or
 * polling the log) in the background.
 */

/** The app as `GET /apps/:id` answers it, with what the viewer may do with it. */
export type AppManageApp = IApp & { _can?: IAppCapabilities };

export type AppManageTabId = "info" | "features" | "docs" | "settings" | "logs";

/** A fixed hid for this code-only layout (made with herp-cli hid). */
export const APP_MANAGE_LAYOUT_HID = "Layout.6af986f1b047c9fc2727c381";

/** Label, icon and the slot each tab shows, in the order of the tab bar. */
const TABS: Record<AppManageTabId, { label: string; icon: string; slot: string }> = {
    info: { label: "Info", icon: "info", slot: "readme" },
    features: { label: "Features", icon: "toggle_on", slot: "features" },
    docs: { label: "Documentation", icon: "menu_book", slot: "documentation" },
    settings: { label: "Configuration", icon: "tune", slot: "settings" },
    logs: { label: "Container log", icon: "terminal", slot: "logs" },
};

/** Where the page jumps after an install: the first of these the app has. Never to Features. */
const AFTER_INSTALL_ORDER: Array<AppManageTabId> = ["settings", "docs", "info"];

/**
 * The tabs the viewer sees for this app, in the order of the tab bar. `features` says whether the
 * page shows the features of the package: it reads them only for an installed app whose package
 * has features, and a viewer who may not install apps does not see them.
 */
export function appManageTabsOf(app: AppManageApp, docs?: IAppDocs, { features = false }: { features?: boolean } = {}): Array<AppManageTabId> {
    const tabs: Array<AppManageTabId> = ["info"];
    if (features) {
        tabs.push("features");
    }
    if (docs?.documentation?.pages.length) {
        tabs.push("docs");
    }
    if (app.installed && app.settingsSchema && app._can?.settings) {
        tabs.push("settings");
    }
    // Only with a container: an app gets one with the install and loses it when an update or a
    // redeploy fails. Without one the server has no log to read.
    if (app.managed && app.containerId && app._can?.logs) {
        tabs.push("logs");
    }
    return tabs;
}

/** The tab that opens first: Info, and right after an install the first tab of AFTER_INSTALL_ORDER. */
export function appManageDefaultTabOf(tabs: Array<AppManageTabId>, afterInstall: boolean): AppManageTabId {
    if (afterInstall) {
        return AFTER_INSTALL_ORDER.find((id) => tabs.includes(id)) ?? "info";
    }
    return "info";
}

/** The layout of the page with these tabs. The tasks slot is only there for an installed app. */
export function buildAppManageLayout({ tabs, defaultTab, installed }: {
    tabs: Array<AppManageTabId>;
    defaultTab: AppManageTabId;
    installed: boolean;
}): ILayoutConfiguration {
    const left: Array<ILayoutElement> = [
        { slot: { id: "general" } },
        { slot: { id: "lifecycle" } },
    ];
    if (installed) {
        left.push({ slot: { id: "tasks" } });
    }

    return {
        layout: {
            _hid: APP_MANAGE_LAYOUT_HID,
            type: "layout",
            bundle: "system",
            name: "appManage",
            label: "App Manage",
            root: {
                id: "root",
                layout: "grid",
                columns: [{ span: 4 }, { span: 8 }],
                gap: "md",
                elements: [
                    { region: { id: "left", layout: "stack", gap: "md", elements: left } },
                    // The tabs sit in their own region and never right in the grid, because the
                    // tabs render a fragment (tab bar and panel) and would take two grid cells.
                    {
                        region: {
                            id: "right",
                            layout: "stack",
                            gap: "md",
                            elements: [{
                                tabs: {
                                    id: "appTabs",
                                    props: {
                                        defaultTab,
                                        onlyActivePanel: true,
                                        tabs: tabs.map((id) => ({
                                            id,
                                            label: TABS[id].label,
                                            icon: TABS[id].icon,
                                            region: { id: `${id}Tab`, layout: "stack", elements: [{ slot: { id: TABS[id].slot } }] },
                                        })),
                                    },
                                },
                            }],
                        },
                    },
                ],
            },
        },
        slots: [],
    };
}
