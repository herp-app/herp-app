import type { SyntheticEvent } from "react";
import { Breadcrumbs, Link } from "@mui/material";
import { useNavigate } from "react-router-dom";
import T from "../translation/Translation";
import { useAtomValue } from "jotai";
import { menusAtom } from "./MenuContext";
import { getPathFromMenu } from "./MenuUtils";
import { tabAtom, useTabId } from "../../app/tabs/TabContext";
import useTabNavigate from "../../app/tabs/useTabNavigate";


export default function MenuBreadcrumb () {
    const menus = useAtomValue(menusAtom);
    const navigate = useNavigate();
    const tabState = useAtomValue(tabAtom);
    const tabId = useTabId();
    const activeTab = tabId ? tabState.tabs.find(t => t.id === tabId) : undefined;
    const {go, back} = useTabNavigate();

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
                            // Skip the persona root menu (first in chain)
                            if (found._hid === path[0] && !found.parent) continue;

                            // For the leaf menu of this entry, prefer resolvedLabel (snapshot from push)
                            const isLeaf = found._hid === menu._hid;
                            const label = isLeaf && entry.resolvedLabel
                                ? entry.resolvedLabel
                                : (activeTab.breadcrumbOverrides[found._hid] ?? found.label);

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
                // Subsequent navStack entries: prefer resolvedLabel snapshot, then overrides, then menu label
                const label = entry.resolvedLabel
                    ?? activeTab.breadcrumbOverrides[menu._hid]
                    ?? menu.label;
                const isLast = stackIdx === activeTab.navStack.length - 1;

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

    return <Breadcrumbs
        aria-label="breadcrumb"
        sx={{fontSize: "0.75rem"}}
    >
        <Link
            color="inherit"
            href={"/"}
            onClick={(e: SyntheticEvent) => {
                e.preventDefault();
                navigate("/");
            }}
        >
            <T>Home</T>
        </Link>

        {breadcrumbItems.map((item, index) => (
            <Link
                key={index}
                color="inherit"
                href="#"
                onClick={(e: SyntheticEvent) => {
                    e.preventDefault();
                    if (item.onClick) item.onClick();
                }}
                sx={{
                    cursor: item.onClick ? "pointer" : "default",
                    textDecoration: item.onClick ? undefined : "none",
                }}
            >
                <T>{item.label}</T>
            </Link>
        ))}
    </Breadcrumbs>
}
