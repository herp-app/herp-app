import type { IMenu, IValues, IViewTable } from "herp-types";
import { Button } from "herp-ui";
import { ButtonGroup } from "@mui/material";
import Icon from "../../../ui/Icon";
import MenuAction from "../../menus/MenuAction";
import T from "../../translation/Translation";

type Props = {
    actions: IViewTable["rowActions"];
    item: IValues;
}

export default function ViewKanbanSidebarActions(props: Props) {
    const {actions, item} = props;

    if (!actions) {
        return null;
    }

    return <ButtonGroup 
            variant="text" 
            aria-label="text button group"
        >
        {actions.map(action => {
            if (!action) {
                return undefined;
            }

            return <ItemActionButton
                key={action._hid}
                action={action}
                item={item}
            />}
        )}
    </ButtonGroup>


}

type ItemActionButtonProps = {
    action: IMenu;
    item: IValues;
}
const ItemActionButton = (props: ItemActionButtonProps) => {
    const {action, item} = props;
    
    return <MenuAction
            menu={action}
            item={item}
        >
                <Button 
                    size="small"
                    startIcon={action.icon && <Icon>{action.icon}</Icon>}
                    color="primary"
                >
                    <T>{action.label}</T>
                </Button>
        </MenuAction> 
    }