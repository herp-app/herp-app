import { getAppConfigs } from "../../../serverconfig/index.js";
import CronService from "../../cron/CronService.js";
import JobStore from "./JobStore.js";
import TriggerStateStore from "./TriggerStateStore.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import { consoleLog } from "../../utils/helper.js";

const DEFAULT_JOB_RETENTION_DAYS = 30;

/**
 * Workflow housekeeping (pattern: NotificationService retention). One daily
 * cron sweep that
 *   - hard-deletes finished jobs (done/failed/cancelled/compensated) older
 *     than `app.workflows.jobRetentionDays` (default 30) — active jobs are
 *     never touched, and
 *   - removes trigger-state guard rows of workflows that no longer exist
 *     (the delete-time cleanup is best-effort and can be missed by a crash).
 *
 * Idempotent and multi-instance safe (CronService locks each tick).
 */
class WorkflowRetentionService {
    private static instance: WorkflowRetentionService;

    public static getInstance(): WorkflowRetentionService {
        if (!WorkflowRetentionService.instance) {
            WorkflowRetentionService.instance = new WorkflowRetentionService();
        }
        return WorkflowRetentionService.instance;
    }

    private constructor() {}

    /** Register the retention cron job. Called at boot. */
    public init(): void {
        CronService.getInstance().register({
            name: "workflows:retention",
            schedule: "30 3 * * *", // daily at 03:30
            runOnInit: false,
            handler: () => void this.purge(),
        });
    }

    /** The sweep itself (the cron handler; tests call it directly). */
    public async purge(now: Date = new Date()): Promise<{ purgedJobs: number; purgedTriggerStates: number }> {
        const retentionDays = getAppConfigs()?.workflows?.jobRetentionDays ?? DEFAULT_JOB_RETENTION_DAYS;
        const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
        const purgedJobs = await JobStore.getInstance().purgeFinished(cutoff);

        const existingWorkflowHids = WorkflowConfigService.getInstance()
            .getWorkflows().data.map(w => w._hid.toString());
        const purgedTriggerStates = await TriggerStateStore.getInstance()
            .purgeForMissingWorkflows(existingWorkflowHids);

        if (purgedJobs > 0 || purgedTriggerStates > 0) {
            consoleLog(`Workflow retention: purged ${purgedJobs} finished jobs and ${purgedTriggerStates} orphaned trigger states`);
        }
        return { purgedJobs, purgedTriggerStates };
    }
}

export default WorkflowRetentionService;
