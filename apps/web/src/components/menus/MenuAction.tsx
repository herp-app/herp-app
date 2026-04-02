import type { IMenu, IValues } from "herp-types";
import ActionDelete from "./actions/DeleteAction";
import useTabNavigate from "../../app/tabs/useTabNavigate";

type Props = {
    children: React.ReactNode;
    menu: IMenu;
    beforeOnClick?: () => void;
    item?: IValues;
}

export default function MenuAction (props: Props) {
    const { children, menu, beforeOnClick, item} = props;
    const { go } = useTabNavigate();

    const onClickHandler = () => {
        if (beforeOnClick) beforeOnClick();
        go(menu, item as { _hid: string } | undefined);
    };

    return <>
        <div onClick={onClickHandler}>
            {children}
        </div>
        {menu.action.delete && <ActionDelete />}
    </>
}
