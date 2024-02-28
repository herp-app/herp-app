import { Button} from "@mui/material";
import Icon from "../../ui/Icon";
import SectionHeaderActions from "../../ui/section/SectionHeaderActions";
import IMenu from "../menus/IMenu";
import useMenuItem from "../menus/useMenuItem";
import { t } from "../translation/Translation";
import { IView } from "./IView";

type Props = {
    actions: IView["actions"];
}

export default function ViewActions (props: Props) {
    const { actions } = props;

    if (!actions) {
        return null;
    }
    
    return <SectionHeaderActions>
        {actions.map(action => <ViewActionButton 
            action={action} 
            key={action._hid} 
        />)}
    </SectionHeaderActions>
}



type ViewActionButtonProps = {
    action: IMenu;
}
const ViewActionButton = (props: ViewActionButtonProps) => {
    const {action} = props;
    const {go} = useMenuItem(action);

    return <Button
            startIcon={action.icon ? <Icon>{action.icon}</Icon> : null}
            onClick={() => { 
                go(); 
            }}
        >
            {t(action.label)}
        </Button>
}