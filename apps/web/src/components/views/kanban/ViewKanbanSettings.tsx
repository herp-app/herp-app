import type { IViewKanbanSettings } from "herp-types";
import { Button, Icon, ListItemText, ListSubheader, Menu, MenuItem, MenuSwitchItem } from "herp-ui";
import { useCallback, useState } from "react";
import { isOfType } from "../../../utils/helper";
import { useT } from "../../translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { viewSettingsAtom, viewQueryAtom, setViewSettingsAtom, setViewQueryAtom } from "../ViewContext";

/**
 * @file The settings of the kanban view on herp-ui: a text button "View" (like Filter, Sort and Select
 * multiple beside it) opening a menu with "Scroll per column" as a switch and the number of items per
 * page as a choice (the current one selected).
 */

const LIMITS = [25, 50, 100, 250, 500];

export function ViewKanbanSettings() {
    const t = useT();
    const settings = useAtomValue(viewSettingsAtom);
    const query = useAtomValue(viewQueryAtom);
    const setSettings = useSetAtom(setViewSettingsAtom);
    const setQuery = useSetAtom(setViewQueryAtom);
    const scrollColumnsSeparately = settings && isOfType<IViewKanbanSettings>(settings, "type", "kanbanSettings") && settings.scrollColumnsSeparately !== undefined ? settings.scrollColumnsSeparately : true;

    const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);

    const onScrollBehaviorChange = useCallback((next: boolean) => {
        setSettings({scrollColumnsSeparately: next})
    }, [setSettings]);

    const changeLimit = (limit: number) => {
        setQuery({
            skip: 0,
            limit,
        });
    }

    return <>
        <Button
            startIcon={<Icon name="tune" size="md" />}
            aria-haspopup="menu"
            aria-expanded={anchorEl !== null}
            onClick={(event) => setAnchorEl(event.currentTarget)}
        >
            {t("View settings")}
        </Button>
        <Menu open={anchorEl !== null} anchorEl={anchorEl} onClose={() => setAnchorEl(null)} placement="bottom-end" aria-label={t("View settings")}>
            <MenuSwitchItem checked={scrollColumnsSeparately} onCheckedChange={onScrollBehaviorChange}>
                <ListItemText>{t("Scroll per Column")}</ListItemText>
            </MenuSwitchItem>
            <ListSubheader>{t("Number of Items:")}</ListSubheader>
            {LIMITS.map(no => <MenuItem key={no} selected={no === query.limit} keepOpen onClick={() => changeLimit(no)}>
                <ListItemText>{no}</ListItemText>
            </MenuItem>)}
        </Menu>
    </>
}
