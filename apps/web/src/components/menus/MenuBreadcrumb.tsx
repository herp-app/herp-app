import type { SyntheticEvent } from "react";
import { Breadcrumbs, Link } from "herp-ui";
import { useNavigate } from "react-router-dom";
import T, { useT } from "../translation/Translation";
import { useAtomValue } from "jotai";
import { menusAtom } from "./MenuContext";
import { getPathFromMenu } from "./MenuUtils";
import { tabAtom, useTabId } from "../../app/tabs/TabContext";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { personaAtom } from "../../app/AppContext";
import { getHid } from "../../utils/helper";

/**
 * @file The breadcrumb of a page on herp-ui Breadcrumbs: "Home" (the persona's primary menu), then
 * the tab's navigation stack — earlier entries as muted links that go back to them, the current
 * page as plain text.
 */

export default function MenuBreadcrumb () {
    const menus = useAtomValue(menusAtom);
    const navigate = useNavigate();
    const tabState = useAtomValue(tabAtom);
    const tabId = useTabId();
    const activeTab = tabId ? tabState.tabs.find(tab => tab.id === tabId) : undefined;
    const {go, back} = useTabNavigate();
    const t = useT();
    const persona = useAtomValue(personaAtom);
    // "Home" is the persona's primary menu (the Home dashboard) — the same
    // target the default landing opens. Navigating to "/" alone does nothing
    // once a tab is active, so open the menu through the tab navigation.
    const primaryMenuHid = getHid(persona?.primaryMenu);
    const homeMenu = primaryMenuHid ? menus.find(m => m._hid === primaryMenuHid) : undefined;

    // Labels are translated at the source: only the static menu label is a UI
    // string. Resolved tab labels / snapshots / overrides are record data (an
    // article number, a customer name) and must not reach the untranslated file.

    // Build breadcrumb from navStack
    // For each navStack entry, resolve its full menu chain,
    // but only show the leaf menu of each entry (the intermediate parents
    // are covered by the first entry's chain).
    const breadcrumbItems: Array<{ label: string; onClick?: () => void }> = [];

    if (activeTab) {
        for (let stackIdx = 0; stackIdx < activeTab.navStack.length; stackIdx++) {
            const entry = activeTab.navStack[stackIdx];
            const menu = menus.find(m => m._hid === entry.menuHid);
            if (!menu) continue;

            if (stackIdx === 0) {
                // First entry: show the full parent chain (excluding root persona menu)
                const path = getPathFromMenu(menu, menus);
                if (path) {
                    let parentHid: string | undefined;
                    for (const segment of path) {
                        const found = menus.find(m =>
                            m.name === segment && (parentHid ? m.parent === parentHid : !m.parent)
                        );
                        if (found) {
                            parentHid = found._hid;
                            // Skip the persona root menu (the primary menu, first in
                            // chain): the leading "Home" crumb already stands for it.
                            // (`path` holds names, so a hid comparison never matched
                            // and the root rendered as a second "Home".)
                            if (!found.parent) continue;

                            // For the leaf menu of this entry, prefer the live
                            // resolved tab label when this entry is the current
                            // page (single-entry stack), then the resolvedLabel
                            // snapshot, then overrides / static menu label.
                            const isLeaf = found._hid === menu._hid;
                            const isCurrent = isLeaf && activeTab.navStack.length === 1;
                            const label = isCurrent && activeTab.label
                                ? activeTab.label
                                : isLeaf && entry.resolvedLabel
                                    ? entry.resolvedLabel
                                    : (activeTab.breadcrumbOverrides[found._hid] ?? t(found.label));

                            if (isLeaf) {
                                // The leaf of the first entry
                                if (activeTab.navStack.length > 1) {
                                    // Clickable: pop back to this entry
                                    const idx = stackIdx;
                                    breadcrumbItems.push({
                                        label,
                                        onClick: () => back(idx),
                                    });
                                } else {
                                    // Current page — not clickable
                                    breadcrumbItems.push({ label });
                                }
                            } else {
                                // Ancestor menu in the chain — navigate if it has an action
                                const ancestorMenu = found;
                                breadcrumbItems.push({
                                    label,
                                    onClick: ancestorMenu.action?.link || ancestorMenu.action?.edit || ancestorMenu.action?.display
                                        ? () => go(ancestorMenu)
                                        : undefined,
                                });
                            }
                        }
                    }
                }
            } else {
                const isLast = stackIdx === activeTab.navStack.length - 1;
                // For the current page prefer the live, resolved tab label (the
                // same value the tab shows) — the resolvedLabel snapshot is only
                // written when a child is pushed, so until then it's empty and
                // the crumb would otherwise fall back to the static menu label
                // ("Manage" instead of "Manage Customers"). Earlier entries use
                // their push-time snapshot, then overrides, then the menu label.
                const label = (isLast && activeTab.label)
                    ? activeTab.label
                    : entry.resolvedLabel
                        ?? activeTab.breadcrumbOverrides[menu._hid]
                        ?? t(menu.label);

                if (isLast) {
                    // Current page — not clickable
                    breadcrumbItems.push({ label });
                } else {
                    // Can pop back to this entry
                    const idx = stackIdx;
                    breadcrumbItems.push({
                        label,
                        onClick: () => back(idx),
                    });
                }
            }
        }
    }

    return <Breadcrumbs aria-label={t("Breadcrumb")}>
        <Link
            color="muted"
            underline="hover"
            href={"/"}
            onClick={(e: SyntheticEvent) => {
                e.preventDefault();
                if (homeMenu) {
                    go(homeMenu);
                } else {
                    navigate("/");
                }
            }}
        >
            <T>Home</T>
        </Link>

        {breadcrumbItems.map((item, index) => item.onClick
            ? <Link
                key={index}
                color="muted"
                underline="hover"
                href="#"
                onClick={(e: SyntheticEvent) => {
                    e.preventDefault();
                    item.onClick?.();
                }}
            >
                {item.label}
            </Link>
            // The current page is no link.
            : <span key={index}>{item.label}</span>
        )}
    </Breadcrumbs>
}
