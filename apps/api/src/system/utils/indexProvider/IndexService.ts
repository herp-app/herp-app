import { Cron } from "croner";
import CronService from "../../cron/CronService.js";
import SystemLogMessageService from "../../systemLogMessages/SystemLogMessageService.js";
import IndexProvider, { resetIndex } from "./index.js";

/**
 * Wires index counters that declare a `reset` cron expression to the
 * CronService: when the schedule fires, the counter is reset to 0 so the next
 * generated value starts again at 1.
 *
 * Used for serials that embed a time window — e.g. inquiry/order numbers built
 * from the calendar week (`{{date(ww)}}{{index(...)}}`) — which must restart
 * each period. Set `reset: "0 0 * * 1"` on such an index to count from 1 again
 * every Monday (start of the ISO calendar week).
 */
class IndexService {
    private static instance: IndexService;

    public static getInstance(): IndexService {
        if (!IndexService.instance) {
            IndexService.instance = new IndexService();
        }
        return IndexService.instance;
    }

    private constructor() {}

    /** Register a reset cron job for every index that declares one. Called at
     *  boot, after CronService.init() and before CronService.start(). */
    public init(): void {
        const indexes = IndexProvider.getAllIndexes();
        for (const index of Object.values(indexes)) {
            if (index.reset) {
                this.registerReset(index.name, index.reset);
            }
        }
    }

    /** (Re)register the reset job for a single index. Invalid cron expressions
     *  are skipped with a logged error so one bad config can't break boot. */
    public registerReset(name: string, schedule: string): void {
        if (!this._isValidSchedule(schedule)) {
            SystemLogMessageService.getInstance().log({
                message: `index reset schedule for "${name}" is invalid: ${schedule}`,
                variant: "error",
                source: "server",
            });
            return;
        }

        CronService.getInstance().register({
            name: `index:reset:${name}`,
            schedule,
            handler: () => { resetIndex(name); },
        });
    }

    /** True if croner can parse the expression (constructed paused, never armed). */
    private _isValidSchedule(schedule: string): boolean {
        try {
            new Cron(schedule, { paused: true }).stop();
            return true;
        } catch {
            return false;
        }
    }
}

export default IndexService;
