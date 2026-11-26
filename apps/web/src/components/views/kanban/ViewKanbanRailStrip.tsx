import type { IForm } from "herp-types";
import type { ReactElement } from "react";
import RecordRailStrip from "../recordRail/RecordRailStrip";

/**
 * @file The kanban view's sidebar rail while no card is chosen. It is the strip of the shared record
 * rail (recordRail/RecordRailStrip.tsx) for the form of the view's cards.
 */

type Props = {
    /** The form of the view's cards (`kanban.editForm`). */
    form: IForm;
    /** The place of the rail right of the board; `null` while it is not attached. */
    target: HTMLElement | null;
};

export default function ViewKanbanRailStrip({ form, target }: Props): ReactElement {
    return <RecordRailStrip form={form} target={target} />;
}
