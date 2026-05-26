import type { IMenu, IValues, IViewTable } from "herp-types";
import { Button, ButtonGroup, IconButton } from "@mui/material";
import Icon from "../../../ui/Icon";
import MenuAction from "../../menus/MenuAction";
import T from "../../translation/Translation";
import { styled } from "@mui/material/styles";

const CustomIconButton = styled(IconButton)(({theme}) => ({
    height: 35,
    width: 35,
    padding: 0,
    "span": {
        fontSize: "1.1rem",
    }
}));


type Props = {
    actions: IViewTable["rowActions"];
    item: IValues;
}

export default function ViewTableRowActions(props: Props) {
    const {actions, item} = props;

    if (!actions) {
        return null;
    }

    return <ButtonGroup 
            variant="text" 
            aria-label="text button group"
            sx={{
                opacity: 0.4,
                "&:hover": {
                    opacity: 1,
                },
            }}
        >
        {actions.map(action => {
        if (!action) {
            return undefined;
        }

        return <RowActionButton
            key={action._hid}
            action={action}
            item={item}
        />}
        )}
    </ButtonGroup>


}

type RowActionButtonProps = {
    action: IMenu;
    item: IValues;
}
const RowActionButton = (props: RowActionButtonProps) => {
    const {action, item} = props;
    
    return <MenuAction
            menu={action}
            item={item}
        >
                {action.icon && <CustomIconButton size="small">
                    <Icon>{action.icon}</Icon>
                </CustomIconButton>}

                {!action.icon && <Button size="small">
                    <T>{action.label}</T>
                </Button>}
        </MenuAction> 
    }