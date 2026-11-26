import type { IEntity, IForm } from "herp-types";
import type { ReactElement } from "react";
import { useAtomValue } from "jotai";
import { viewConfigAtom } from "../ViewContext";
import RecordRail from "../recordRail/RecordRail";

/**
 * @file The chosen card of a kanban view in the view's sidebar rail. The shared record rail does the
 * work (recordRail/RecordRail.tsx). This file only adds what the kanban knows: the card actions of
 * the view (`viewType.kanban.itemActions`) become the ⋮ menu beside the section "Edit".
 */

type Props = {
    form: IForm;
    entity: IEntity;
    handleClose?: () => void;
    contentId: string;
    /** The place of the rail right of the board; `null` while it is not attached. */
    railTarget: HTMLElement | null;
}

export default function ViewKanbanSidebar(props: Props): ReactElement {
    const { form, entity, contentId, railTarget } = props;
    const viewConfiguration = useAtomValue(viewConfigAtom);
    return <RecordRail
        form={form}
        entity={entity}
        contentId={contentId}
        target={railTarget}
        itemActions={viewConfiguration.viewType.kanban?.itemActions}
    />;
}
