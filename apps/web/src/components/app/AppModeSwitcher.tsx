import type IAppState from "../../app/IApp";
import { Box, Button, ClickAwayListener, Grow, MenuItem, MenuList, Paper, Popper, Typography } from "@mui/material";
import ExpandMore from "@mui/icons-material/ExpandMore";
import React from "react";
import { useSetAtom } from "jotai";
import { appModeAtom, setAppModeAtom } from "../../app/AppContext";
import T from "../translation/Translation";
import { useNavigate } from "react-router-dom";
import { useAtomValue } from "jotai";
import { userAtom, adminModeAtom } from "../user/UserContext";


export default function AppModeSwitcher() {
    const user = useAtomValue(userAtom);
    const adminMode = useAtomValue(adminModeAtom);

    return <Box marginLeft={2}>
        {!adminMode && <Typography>
             {user.realName}
        </Typography>}
        
        
        {adminMode && <ModeSwitcher />}

        
    </Box>
}

function ModeSwitcher() {
    const appMode = useAtomValue(appModeAtom);
    const user = useAtomValue(userAtom);
    const [open, setOpen] = React.useState<boolean>(false);
    const anchorRef = React.useRef<HTMLButtonElement>(null);
    const setAppMode = useSetAtom(setAppModeAtom);
    const navigate = useNavigate();
  
    const handleToggle = () => {
      setOpen((prevOpen) => !prevOpen);
    };
  
    const handleClose = (target: HTMLElement) => {
      if (anchorRef.current && anchorRef.current.contains(target)) {
        return;
      }
  
      setOpen(false);
    };
  
    function handleListKeyDown(event: React.KeyboardEvent) {
      if (event.key === 'Tab') {
        event.preventDefault();
        setOpen(false);
      }
    }
  
    // return focus to the button when we transitioned from !open -> open
    const prevOpen = React.useRef(open);
    React.useEffect(() => {
      if (prevOpen.current === true && open === false) {
        anchorRef.current!.focus();
      }
  
      prevOpen.current = open;
    }, [open]);


    const changeMode = (event: React.MouseEvent<EventTarget>, mode: IAppState["appMode"]) => {
        setAppMode(mode);
        switch (mode) {
            case "admin":
                navigate("/admin");
                break;
            default:
                navigate("/");
        }
        handleClose(event.target as HTMLElement);
    }


    return <Box>
    <Button
        variant="text"
        endIcon={<ExpandMore />}
        ref={anchorRef}
        aria-controls={open ? 'menu-list-grow' : undefined}
        aria-haspopup="true"
        onClick={handleToggle}
        sx={{
            color: "text.primary"
        }}
    >
        {appMode === "admin" ? "Admin: " : "User: "} {user.realName}
  </Button>

  <Popper open={open} anchorEl={anchorRef.current} role={undefined} transition disablePortal>
  {({ TransitionProps, placement }) => (
    <Grow
      {...TransitionProps}
      style={{ transformOrigin: placement === 'bottom' ? 'center top' : 'center bottom' }}
    >
      <Paper>
        <ClickAwayListener onClickAway={(e) => handleClose(e.target as HTMLElement)}>
          <MenuList autoFocusItem={open} id="menu-list-grow" onKeyDown={handleListKeyDown}>
            <MenuItem selected={appMode === "user"} onClick={(e) => changeMode(e, "user")}><T>User</T></MenuItem>
            <MenuItem selected={appMode === "admin"} onClick={(e) => changeMode(e, "admin")}><T>Admin</T></MenuItem>
          </MenuList>
        </ClickAwayListener>
      </Paper>
    </Grow>
  )}
</Popper>
    
</Box>
}