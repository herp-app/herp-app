import BackupRunner from "./BackupRunner";
import Scheduler from "./Scheduler";
import ServiceApi from "./ServiceApi";
import Config from "./config";

const REFETCH_INTERVAL_MS = 3 * 60 * 60 * 1000; // 3h
const COMMAND_POLL_MS = 15_000;
const ENROLL_RETRY_MS = 30_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

Config.load();

const api = new ServiceApi();
const runner = new BackupRunner(api);
const scheduler = new Scheduler(api, runner);

/** Enroll once (zero-config bootstrap), retrying until the service answers. */
async function ensureEnrolled(): Promise<void> {
    if (Config.identifier) {
        console.log("Already enrolled as", Config.clientId);
        return;
    }
    for (;;) {
        try {
            const { clientId, identifier } = await api.enroll();
            Config.setIdentity(identifier, clientId);
            console.log("Enrolled with backup service as", clientId);
            return;
        } catch (e) {
            console.warn("Enrollment failed, retrying in 30s:", e instanceof Error ? e.message : e);
            await sleep(ENROLL_RETRY_MS);
        }
    }
}

/** Pull and act on any pending run-now / cancel commands. */
async function pollCommands(): Promise<void> {
    try {
        const commands = await api.getCommands();
        for (const cmd of commands) {
            if (cmd.type === "run" && cmd.backup) {
                const backup = scheduler.getBackup(cmd.backup);
                if (backup) {
                    console.log("Run-now command for", backup.name);
                    void runner.run(backup);
                }
            } else if (cmd.type === "cancel" && cmd.jobId) {
                console.log("Cancel command for job", cmd.jobId);
                runner.cancelJob(cmd.jobId);
            }
        }
    } catch (e) {
        console.warn("Command poll failed", e instanceof Error ? e.message : e);
    }
}

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal} — aborting running backups and killing their containers`);
    try {
        await runner.abortAll();
    } finally {
        process.exit(0);
    }
}

async function main(): Promise<void> {
    await ensureEnrolled();
    await scheduler.refetch();

    setInterval(() => void scheduler.refetch(), REFETCH_INTERVAL_MS);
    setInterval(() => void pollCommands(), COMMAND_POLL_MS);

    process.on("SIGTERM", () => void shutdown("SIGTERM"));
    process.on("SIGINT", () => void shutdown("SIGINT"));

    console.log("Backup client running for", Config.hostname);
}

void main();
