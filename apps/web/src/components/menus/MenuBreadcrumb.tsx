import type { SyntheticEvent } from "react";
import { Breadcrumbs, Link } from "@mui/material";
import { useNavigate } from "react-router-dom";
import T from "../translation/Translation";
import { useMenuState } from "./MenuContext";
import { getPathFromMenu } from "./MenuUtils";
import { useActiveTab } from "../../app/tabs/TabContext";
import useTabNavigate from "../../app/tabs/useTabNavigate";


export default function MenuBreadcrumb () {
    const {menus} = useMenuState();
    const navigate = useNavigate();
    const activeTab = useActiveTab();
    const {go} = useTabNavigate();

    // Build menu chain from active tab's menuHid up the parent hierarchy
    const menuChain: typeof menus = [];
    if (activeTab) {
        const menu = menus.find(m => m._hid === activeTab.menuHid);
        if (menu) {
            const path = getPathFromMenu(menu, menus);
            if (path) {
                let parentHid: string | undefined;
                for (const segment of path) {
                    const found = menus.find(m =>
                        m.name === segment && (parentHid ? m.parent === parentHid : !m.parent)
                    );
                    if (found) {
                        menuChain.push(found);
                        parentHid = found._hid;
                    }
                }
            }
        }
    }

    const getLabel = (menu: typeof menus[0]): string => {
        if (activeTab?.breadcrumbOverrides[menu._hid]) {
            return activeTab.breadcrumbOverrides[menu._hid];
        }
        return menu.label;
    };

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

    {menuChain.map((menu, index) => {
        if (index === 0) {
            return null;
        }

        return <Link
                key={menu._hid}
                color="inherit"
                href="#"
                onClick={(e: SyntheticEvent) => {
                    e.preventDefault();
                    go(menu);
                }}
            >
                <T>{getLabel(menu)}</T>
            </Link>
        })}

  </Breadcrumbs>

}