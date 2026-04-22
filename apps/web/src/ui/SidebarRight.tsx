import { Box, Drawer } from "@mui/material";
import { useAtomValue, useSetAtom } from "jotai";
import { sidebarRightWidthAtom, setSidebarRightWidthAtom } from "../app/AppContext";
import DrawerResizeDragger from "../app/DrawerResizeDragger";


type Props = {
    sidebar: React.ReactNode;
    children: React.ReactNode;
    open: boolean;
    id: string;
};


export default function SidebarRight(props: Props) {
    const {sidebar, children, open, id} = props;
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
                        overflow: "auto",
                        height: "100%",
                    },
                    position: "relative",
                }}
                variant="persistent"
                anchor="right"
                open={open}
            >
            <DrawerResizeDragger 
                position="left" 
                drawerWidth={drawerWidth}
                onChange={(width) => setSidebarWidth({ key: id, width })}
            />
                <Box sx={{p: 2}}>
                    {sidebar}
                </Box>
            </Drawer>
        
    </Box>
}
