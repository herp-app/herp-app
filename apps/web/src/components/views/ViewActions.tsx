import type { IMenu, IView } from "herp-types";
import { Button} from "@mui/material";
import Icon from "../../ui/Icon";
import SectionHeaderActions from "../../ui/section/SectionHeaderActions";
import useMenuItem from "../menus/useMenuItem";
import WorkflowActionButton from "../menus/WorkflowActionButton";
import { useT } from "../translation/Translation";

type Props = {
    actions: IView["actions"];
}

export default function ViewActions (props: Props) {
    const { actions } = props;

    if (!actions || actions.length === 0) {
        return null;
    }

    return <SectionHeaderActions>
        {actions.map((action, i) => {
            // Defensive: if the action is still a hid string (populate didn't
            // resolve it), skip — there's nothing meaningful to render.
            if (!action || typeof action !== 'object' || !action._hid) {
                return null;
            }
            return <ViewActionButton
                action={action}
                key={String(action._hid) || i}
            />;
        })}
    </SectionHeaderActions>
}



type ViewActionButtonProps = {
    action: IMenu;
}
const ViewActionButton = (props: ViewActionButtonProps) => {
    const t = useT();
    const {action} = props;
    const {go} = useMenuItem(action);

    // Workflow trigger arm: self-contained button (pulls its record from the
    // data context, shows the live run status).
    if (action.action?.workflow) {
        return <WorkflowActionButton action={action} />;
    }

    return <Button
            startIcon={action.icon ? <Icon>{action.icon}</Icon> : null}
            onClick={() => { 
                go(); 
            }}
        >
            {t(action.label)}
        </Button>
}