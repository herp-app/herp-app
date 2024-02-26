import { useDataContextSet, useDataContextClear } from "../../app/dataContext/DataContext";
import { IValues } from "../../app/IApp";
import ActionDelete from "./actions/DeleteAction";
import IMenu from "./IMenu";
import useMenuNavigate from "./useMenuNavigate";

type Props = {
    children: React.ReactNode;
    menu: IMenu;
    beforeOnClick?: () => void;
    item?: IValues;
}

export default function MenuAction (props: Props) {
    const { children, menu, beforeOnClick, item} = props;
    const {go} = useMenuNavigate();
    const [, setDelete] = useDataContextSet("delete");
    const [, setContentId ]= useDataContextSet<{contentId: string}>("contentId");
    const unsetContentId = useDataContextClear("contentId");


    const onClickHandler = () => {
        // call hook
        if (beforeOnClick) beforeOnClick();

        if (menu.action.link) {
            go(menu);
        }

        if (menu.action.edit) {
            if (item) {
                setContentId({contentId: item._hid.toString()});
            }
            if (!item) {
                unsetContentId();
            }
            go(menu);
        }

        if (item && menu.action.delete) {
            setDelete(item);
        }
    };

    return <>
        <div onClick={onClickHandler}>
            {children}
        </div>
        {menu.action.delete && <ActionDelete />}
    </>
}