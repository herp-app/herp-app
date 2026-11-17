import type { IMenu, IValues, IViewTable } from "herp-types";
import { Button, Icon, IconButton, Tooltip } from "herp-ui";
import MenuAction from "../../menus/MenuAction";
import ActionTooltipTitle from "../../menus/ActionTooltipTitle";
import { canOpenInNewTab } from "../../../app/tabs/newTabClick";
import { useT } from "../../translation/Translation";
import styles from "./ViewTableRowActions.module.css";

/**
 * @file The row actions of the table view (designer's table board): an action with an icon is a
 * round 36px IconButton named and tooltipped by its label, one without a small text Button; side by
 * side, right-aligned. An action that opens a page adds the new-tab shortcut to its tooltip.
 */

type Props = {
    actions: IViewTable["rowActions"];
    item: IValues;
}

export default function ViewTableRowActions(props: Props) {
    const {actions, item} = props;

    if (!actions) {
        return null;
    }

    return <span className={styles.root}>
        {actions.map(action => {
            if (!action) {
                return undefined;
            }
            return <RowActionButton
                key={action._hid}
                action={action}
                item={item}
            />;
        })}
    </span>;
}

type RowActionButtonProps = {
    action: IMenu;
    item: IValues;
}

const RowActionButton = (props: RowActionButtonProps) => {
    const t = useT();
    const {action, item} = props;
    const label = t(action.label);
    const newTab = canOpenInNewTab(action);

    return <MenuAction
            menu={action}
            item={item}
        >
            {action.icon
                ? <Tooltip title={<ActionTooltipTitle label={label} newTab={newTab} />}>
                    <IconButton aria-label={label}><Icon name={action.icon} size="md" /></IconButton>
                </Tooltip>
                : newTab
                    ? <Tooltip title={<ActionTooltipTitle newTab />}><Button size="small">{label}</Button></Tooltip>
                    : <Button size="small">{label}</Button>}
        </MenuAction>;
}
