import type { Day } from "herp-times";
import { todayIn } from "herp-times";
import { useEffect, useState } from "react";
import { millisUntilDayEnd } from "./viewDays";

/**
 * @file "Today" of a time view: the day in the zone it gets (the planner: the tenant zone, plan 4.4,
 * the calendar: the display zone). A view that stays open over midnight moves its today with a timer
 * until the next day starts in that zone. Without a zone there is no today yet, the view waits.
 */

interface ITodayOfZone {
    zone: string;
    today: Day;
    /** Counts the timer runs, so a timer that fires a moment too early starts a new one. */
    tick: number;
}

/** The day of now in `zone`, undefined without a zone. It moves at midnight of the zone. */
export function useToday(zone: string | undefined): Day | undefined {
    const [state, setState] = useState<ITodayOfZone | undefined>(() => (zone ? { zone, today: todayIn(zone), tick: 0 } : undefined));
    // a new zone takes its own today in the same render
    const current = zone ? (state?.zone === zone ? state : { zone, today: todayIn(zone), tick: 0 }) : undefined;
    if (current !== state) setState(current);

    const today = current?.today;
    const tick = current?.tick ?? 0;
    useEffect(() => {
        if (!zone || !today) return undefined;
        const timer = setTimeout(() => setState({ zone, today: todayIn(zone), tick: tick + 1 }), millisUntilDayEnd(today, zone));
        return () => clearTimeout(timer);
    }, [zone, today, tick]);

    return today;
}
