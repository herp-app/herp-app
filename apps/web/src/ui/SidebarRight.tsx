import { Box, Drawer } from "@mui/material";
import { useAtomValue, useSetAtom } from "jotai";
import { sidebarRightWidthAtom, setSidebarRightWidthAtom } from "../app/AppContext";
import { useT } from "../components/translation/Translation";
import ResizeHandle from "./resizeHandle/ResizeHandle";

/**
 * @file A page with a sidebar on its right (the designers): the page scrolls on the left, the
 * sidebar keeps its width per `id` and is resized on its left edge with the app's shared
 * `ResizeHandle`. The sidebar scrolls in an inner box, so the handle is not clipped and stays in
 * place while the sidebar scrolls. Still on the MUI Drawer, herp-ui has no drawer yet.
 */

type Props = {
    sidebar: React.ReactNode;
    children: React.ReactNode;
    open: boolean;
    id: string;
};


export default function SidebarRight(props: Props) {
    const {sidebar, children, open, id} = props;
    const t = useT();
    const sidebarRightWidth = useAtomValue(sidebarRightWidthAtom);
    const drawerWidth = sidebarRightWidth[id] ? sidebarRightWidth[id] : 350;
    const setSidebarWidth = useSetAtom(setSidebarRightWidthAtom);

    return <Box
        sx={{
            display: "flex",
            height: theme => `calc(100% + ${theme.spacing(4)})`,
            m: -2,
        }}
    >
        <Box
            sx={{
                flexGrow: 1,
                overflow: "auto",
                height: "100%",
                p: 2,
            }}
        >
            {children}
        </Box>
        <Drawer
                sx={{
                    width: open ? drawerWidth : 0,
                    flexShrink: 0,
                    height: "100%",
                    '& .MuiDrawer-paper': {
                        width: drawerWidth,
                        boxSizing: 'border-box',
                        height: "auto",
                        bottom: 0,
                    },
                    '& .MuiPaper-root': {
                        position: "static",
                        // The paper does not scroll or clip: the resize handle lies over its left edge.
                        overflow: "visible",
                        height: "100%",
                    },
                    position: "relative",
                }}
                variant="persistent"
                anchor="right"
                open={open}
            >
                <ResizeHandle
                    edge="left"
                    width={drawerWidth}
                    label={t("Resize sidebar")}
                    onChange={(width) => setSidebarWidth({ key: id, width })}
                />
                <Box sx={{ p: 2, height: "100%", overflow: "auto", boxSizing: "border-box" }}>
                    {sidebar}
                </Box>
            </Drawer>

    </Box>
}
