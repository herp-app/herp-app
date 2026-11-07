import type { IMenu, ISchema, IValues } from "herp-types";
import type { SyntheticEvent } from "react";
import { useState } from "react";
import { Box, Button, IconButton, ListItemIcon, ListItemText, Menu, MenuItem } from "@mui/material";
import MoreVert from "@mui/icons-material/MoreVert";
import Icon from "../../ui/Icon";
import { DataContextProvider } from "../../app/dataContext/DataContext";
import RecordContextPublisher from "../records/RecordContextPublisher";
import MenuAction from "../menus/MenuAction";
import useResolvedMenus, { type MenuReference } from "../menus/useResolvedMenus";
import useVisibleMenus from "../menus/useVisibleMenus";
import { useT } from "../translation/Translation";
import { getHid } from "../../utils/helper";

/**
 * @file The actions of a timeline entry: the menus of the display the entry is drawn with, each
 * acting on the entry's own record — a workflow arm receives it as `contentId`, a navigation arm
 * opens it, and a create form's prefill resolves `{{context(contentId:…)}}` / `contentValues` to it,
 * because the actions publish the entry record in a data context of their own. Up to two usable
 * actions sit as compact buttons in the entry's header, more behind an overflow menu.
 */

/** More actions than this fold into the overflow menu. */
const INLINE_LIMIT = 2;

type Props = {
    /** The display's `actions`: populated menus or hids (resolved like the timeline's own). */
    actions?: ReadonlyArray<MenuReference>;
    /** The entry's record — the one the actions act on. */
    item: IValues;
    /** The schema of the entry's record (the display's entity fields), published with it. */
    schema: ISchema;
};

export default function TimelineEntryActions({ actions, item, schema }: Props) {
    const menus = useResolvedMenus(actions);
    if (menus.length === 0) return null;
    // The entry's record is the innermost `contentId` / `contentValues` for its actions, so a
    // prefill pill yields the entry, not the timeline's host record.
    return (
        <DataContextProvider contextName="timelineEntry">
            <RecordContextPublisher hid={getHid(item)} values={item} schema={schema} />
            <EntryActionBar menus={menus} item={item} />
        </DataContextProvider>
    );
}

/** The usable actions laid out: inline buttons, or an overflow menu when there are more than
 *  {@link INLINE_LIMIT}. Counts only what the user can use, so no empty or needless overflow. */
function EntryActionBar({ menus, item }: { menus: ReadonlyArray<IMenu>; item: IValues }) {
    const t = useT();
    const visible = useVisibleMenus(menus, item._hid ? getHid(item) : undefined);
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

    if (visible.length === 0) return null;

    // A click or key on an action stays with it: the card, or a list entry the timeline sits in,
    // must not react as well. The overflow menu is portaled, but React events still bubble here.
    const stop = (event: SyntheticEvent) => event.stopPropagation();

    return (
        <Box onClick={stop} onKeyDown={stop} sx={{ display: "flex", alignItems: "center", gap: 0.25, flexShrink: 0 }}>
            {visible.length <= INLINE_LIMIT
                ? visible.map((menu) => (
                    <MenuAction key={String(menu._hid)} menu={menu} item={item}>
                        <Button
                            size="small"
                            variant="text"
                            startIcon={menu.icon ? <Icon sx={{ fontSize: 18 }}>{menu.icon}</Icon> : undefined}
                            sx={{ py: 0, minWidth: 0, textTransform: "none" }}
                        >
                            {t(menu.label)}
                        </Button>
                    </MenuAction>
                ))
                : <>
                    <IconButton
                        size="small"
                        aria-label={t("More actions")}
                        aria-haspopup="true"
                        aria-expanded={anchorEl ? "true" : undefined}
                        onClick={(event) => setAnchorEl(event.currentTarget)}
                    >
                        <MoreVert fontSize="small" />
                    </IconButton>
                    <Menu anchorEl={anchorEl} open={Boolean(anchorEl)} onClose={() => setAnchorEl(null)}>
                        {visible.map((menu) => <OverflowItem key={String(menu._hid)} menu={menu} item={item} onNavigate={() => setAnchorEl(null)} />)}
                    </Menu>
                </>}
        </Box>
    );
}

/** One action in the overflow menu. A navigation closes the menu; a workflow arm keeps it open,
 *  so its live run status stays in view (like a kanban card's menu), and so does a delete arm —
 *  its confirmation dialog is rendered by this entry, so closing the menu would unmount it. */
function OverflowItem({ menu, item, onNavigate }: { menu: IMenu; item: IValues; onNavigate: () => void }) {
    const t = useT();
    return (
        <MenuAction menu={menu} item={item} beforeOnClick={menu.action?.delete ? undefined : onNavigate}>
            <MenuItem dense>
                <ListItemIcon>{menu.icon && <Icon>{menu.icon}</Icon>}</ListItemIcon>
                <ListItemText>{t(menu.label)}</ListItemText>
            </MenuItem>
        </MenuAction>
    );
}
