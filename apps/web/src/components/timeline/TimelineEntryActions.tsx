import type { IMenu, ISchema, IValues } from "herp-types";
import type { SyntheticEvent } from "react";
import { Button, Icon } from "herp-ui";
import { DataContextProvider } from "../../app/dataContext/DataContext";
import RecordContextPublisher from "../records/RecordContextPublisher";
import MenuAction from "../menus/MenuAction";
import useResolvedMenus, { type MenuReference } from "../menus/useResolvedMenus";
import useVisibleMenus from "../menus/useVisibleMenus";
import { useT } from "../translation/Translation";
import { getHid } from "../../utils/helper";
import ViewKanbanItemActions from "../views/kanban/ViewKanbanItemActions";
import styles from "./TimelineEntryActions.module.css";

/**
 * @file The actions of a timeline entry: the menus of the display the entry is drawn with, each
 * acting on the entry's own record — a workflow arm receives it as `contentId`, a navigation arm
 * opens it, and a create form's prefill resolves `{{context(contentId:…)}}` / `contentValues` to it,
 * because the actions publish the entry record in a data context of their own. Up to two usable
 * actions sit as small herp-ui buttons in the entry's header; more sit behind the ⋮ menu every
 * entry of the app uses (ViewKanbanItemActions): a delete closes it and shows its confirmation
 * beside it, a workflow item keeps it open, a page action offers a new tab and a split.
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

/** The usable actions laid out: inline buttons, or the ⋮ menu when there are more than
 *  {@link INLINE_LIMIT}. Counts only what the user can use, so no empty or needless menu. */
function EntryActionBar({ menus, item }: { menus: ReadonlyArray<IMenu>; item: IValues }) {
    const t = useT();
    const visible = useVisibleMenus(menus, item._hid ? getHid(item) : undefined);

    if (visible.length === 0) return null;

    // A click or key on an action stays with it: the card, or a list entry the timeline sits in,
    // must not react as well. The menu is portaled, but React events still bubble here.
    const stop = (event: SyntheticEvent) => event.stopPropagation();

    return (
        <div className={styles.bar} onClick={stop} onKeyDown={stop}>
            {visible.length <= INLINE_LIMIT
                ? visible.map((menu) => (
                    <MenuAction key={String(menu._hid)} menu={menu} item={item}>
                        <Button
                            size="small"
                            variant="text"
                            startIcon={menu.icon ? <Icon name={menu.icon} size="md" /> : undefined}
                        >
                            {t(menu.label)}
                        </Button>
                    </MenuAction>
                ))
                : <ViewKanbanItemActions actions={[...visible]} item={item} size="small" />}
        </div>
    );
}
