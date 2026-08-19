import type BackupStore from "../BackupStore.js";
import { requireClient } from "../auth.js";
import type { RouteApp } from "../http.js";
import { pruneJobLogs } from "../jobRetention.js";
import type { JobStatus } from "../types.js";

interface CreateJobBody {
    backup: string;
    stepTotal?: number;
}

interface LogBody {
    chunk: string;
}

interface HeartbeatBody {
    currentStep?: string;
    stepIndex?: number;
    stepTotal?: number;
    percentage?: number;
}

interface FinalizeBody {
    status: JobStatus;
    reason?: string;
}

const TERMINAL: JobStatus[] = ["completed", "failed", "incomplete"];

/**
 * Job reporting routes. The client owns execution; the app owns the record.
 * Logs are append-only (no read-modify-write on the client) and every contact
 * refreshes the heartbeat so stale jobs can be reconciled.
 */
export function registerJobRoutes(app: RouteApp, store: BackupStore): void {
    /** Create a job for a backup and put it straight into `running`. */
    app.post("/backup/jobs", async (req, res) => {
        const client = await requireClient(req, res, store);
        if (!client) return;

        const body = (req.body ?? {}) as CreateJobBody;
        if (!body.backup) {
            return res.code(400).send({ error: "backup is required" });
        }

        const now = new Date().toISOString();
        const job = await store.createJob({
            backup: body.backup,
            status: ["running"],
            startedAt: now,
            lastHeartbeatAt: now,
            stepIndex: 0,
            stepTotal: body.stepTotal,
            percentage: 0,
            logs: "",
        });
        return res.code(201).send({ jobId: job._hid });
    });

    /** Append a log chunk. Centralised here so the client never read-modify-writes. */
    app.post("/backup/jobs/:id/logs", async (req, res) => {
        const client = await requireClient(req, res, store);
        if (!client) return;

        const id = (req.params as { id: string }).id;
        const body = (req.body ?? {}) as LogBody;
        if (typeof body.chunk !== "string") {
            return res.code(400).send({ error: "chunk is required" });
        }

        const job = await store.getJob(id);
        const logs = (job.logs ? job.logs + "\n" : "") + body.chunk;
        await store.updateJob(id, { logs, lastHeartbeatAt: new Date().toISOString() });
        return res.send({ ok: true });
    });

    /** Liveness + progress for the running job. */
    app.post("/backup/jobs/:id/heartbeat", async (req, res) => {
        const client = await requireClient(req, res, store);
        if (!client) return;

        const id = (req.params as { id: string }).id;
        const body = (req.body ?? {}) as HeartbeatBody;
        await store.updateJob(id, {
            status: ["running"],
            currentStep: body.currentStep,
            stepIndex: body.stepIndex,
            stepTotal: body.stepTotal,
            percentage: body.percentage,
            lastHeartbeatAt: new Date().toISOString(),
        });
        return res.send({ ok: true });
    });

    /** Finalise a job (completed / failed / incomplete) and update its backup. */
    app.patch("/backup/jobs/:id", async (req, res) => {
        const client = await requireClient(req, res, store);
        if (!client) return;

        const id = (req.params as { id: string }).id;
        const body = (req.body ?? {}) as FinalizeBody;
        if (!body.status || !TERMINAL.includes(body.status)) {
            return res.code(400).send({ error: `status must be one of ${TERMINAL.join(", ")}` });
        }

        const finishedAt = new Date().toISOString();
        const job = await store.getJob(id);
        const durationMs = job.startedAt ? Date.parse(finishedAt) - Date.parse(job.startedAt) : undefined;

        await store.updateJob(id, {
            status: [body.status],
            reason: body.reason,
            finishedAt,
            durationMs,
            percentage: body.status === "completed" ? 100 : job.percentage,
        });

        // Reflect the outcome on the parent backup for the dashboard.
        if (job.backup) {
            const backup = await store
                .updateBackup(job.backup.toString(), { lastJob: id, lastRunAt: finishedAt })
                .catch((e) => {
                    console.warn("Failed to update backup last-run state", e);
                    return undefined;
                });

            // A finished run is the moment this backup's history grew by one, so it is also the
            // moment to bring it back to the number of logs the operator asked to keep. Never
            // awaited into the answer: the client is done and must not wait for housekeeping.
            if (backup) {
                void pruneJobLogs(store, backup);
            }
        }

        return res.send({ ok: true, status: body.status });
    });
}
