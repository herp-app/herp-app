import type { Day } from "herp-times";
import type { ReactElement } from "react";
import { addDays } from "herp-times";
import { useT } from "../../translation/Translation";
import DateNavigator from "../time/DateNavigator";
import { rangeLabelOf } from "../time/dayFormat";

/**
 * @file The navigation of the planner on the shared DateNavigator: one week back, today, one week
 * on, a jump to a date and the range of the window. A step moves the window start by seven days.
 * "Today" forgets the stored start, so the window follows today again. The planner stores every
 * other start per view.
 */

type Props = {
    firstDay: Day;
    /** The last shown day. */
    lastDay: Day;
    onStart: (day: Day | undefined) => void;
    locale: string;
};

export default function PlannerToolbar({ firstDay, lastDay, onStart, locale }: Props): ReactElement {
    const t = useT();
    return <DateNavigator
        label={rangeLabelOf(firstDay, lastDay, locale)}
        previousLabel={t("Previous week")}
        nextLabel={t("Next week")}
        jumpValue={firstDay}
        onPrevious={() => onStart(addDays(firstDay, -7))}
        onNext={() => onStart(addDays(firstDay, 7))}
        onToday={() => onStart(undefined)}
        onJump={onStart}
    />;
}
