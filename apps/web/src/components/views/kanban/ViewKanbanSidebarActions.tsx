import { Button, ButtonGroup } from "@mui/material";
import { IValues } from "../../../app/IApp";
import Icon from "../../../ui/Icon";
import IMenu from "../../menus/IMenu";
import MenuAction from "../../menus/MenuAction";
import T from "../../translation/Translation";
import { IViewTable } from "../IView";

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