import type { IViewKanbanSettings } from "herp-types";
import { Button, ButtonGroup, Checkbox, FormControlLabel, FormGroup, Menu, MenuItem } from "@mui/material";
import { useCallback, useState } from "react";
import { isOfType } from "../../../utils/helper";
import T from "../../translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { viewSettingsAtom, viewQueryAtom, setViewSettingsAtom, setViewQueryAtom } from "../ViewContext";
import SettingsIcon from '@mui/icons-material/Settings';

export function ViewKanbanSettings() {
    const settings = useAtomValue(viewSettingsAtom);
    const query = useAtomValue(viewQueryAtom);
    const setSettings = useSetAtom(setViewSettingsAtom);
    const setQuery = useSetAtom(setViewQueryAtom);
    const scrollColumnsSeparately = settings && isOfType<IViewKanbanSettings>(settings, "type", "kanbanSettings") && settings.scrollColumnsSeparately !== undefined ? settings.scrollColumnsSeparately : true;
    
    const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
    const open = Boolean(anchorEl);

    const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
        setAnchorEl(event.currentTarget);
    };
    const handleClose = () => {
        setAnchorEl(null);
    };

    const onScrollBehaviorChange = useCallback(() => {
        setSettings({scrollColumnsSeparately: !scrollColumnsSeparately})
    }, [scrollColumnsSeparately, setSettings]);

    const changeLimit = (limit: number) => {
        setQuery({
            skip: 0,
            limit,
        });
    }


    return <>
        <Button onClick={handleClick} variant="outlined">
            <SettingsIcon />
        </Button>
        <Menu
            id="view-settings-menu"
            anchorEl={anchorEl}
            open={open}
            onClose={handleClose}
        >
            <MenuItem>
                <FormGroup>
                    <FormControlLabel control={<Checkbox checked={scrollColumnsSeparately} />} label={<T>Scroll per Column</T>} onChange={onScrollBehaviorChange} />
                </FormGroup>
            </MenuItem>
            <MenuItem>
                <T>Number of Items:</T>
                <ButtonGroup>
                    {[25, 50, 100, 250, 500].map(no => <Button variant={no === query.limit ? "contained" : "outlined"} key={no} onClick={() => changeLimit(no)}>{no}</Button>)}
                </ButtonGroup>
            </MenuItem>
        </Menu>
        
    </>
}