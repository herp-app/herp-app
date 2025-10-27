import type { SyntheticEvent } from "react";
import { Breadcrumbs, Link } from "@mui/material";
import { useLocation, useNavigate } from "react-router-dom";
import T from "../translation/Translation";
import { useMenuState } from "./MenuContext";
import { getMenusFromPath } from "./MenuUtils";
import useMenuNavigate from "./useMenuNavigate";


export default function MenuBreadcrumb () {

    const {menus} = useMenuState();
    const location = useLocation();
    const navigate = useNavigate();
    const {go} = useMenuNavigate();

    const path = location.pathname.split("/").slice(1);
    const menuPath = getMenusFromPath(menus, path);
    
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

    {menuPath?.map((menu, index) => {
        const href = "/" + path.slice(0, index + 1).join("/");

        if (index === 0) {
            return null;
        }

        return <Link 
                key={menu._hid} 
                color="inherit" 
                href={href}
                onClick={(e: SyntheticEvent) => {
                    e.preventDefault();
                    go(menu)
                }}
            >
                <T>{menu.label}</T>
            </Link>
        })}

  </Breadcrumbs>

}