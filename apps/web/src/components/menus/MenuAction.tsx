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

    // `menu` can arrive in an unpopulated form (just a hid string or an
    // object whose `action` block hasn't been resolved yet, e.g. when a
    // view's `rowActions` reference a freshly-created menu the
    // `/menus` cache hasn't refetched). Render the children inertly
    // rather than crashing the whole row on `menu.action.delete`.
    if (!menu || typeof menu !== 'object' || !menu.action) {
        return <>{children}</>;
    }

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
