import BackupJob from "../../BackupJob";
import { IBackupCommand } from "../../types";
import BatchLogger from "../../utils/BatchLogger";
import nexec from "../../utils/exec";

export default async function command(props: {
    command: IBackupCommand;
    job: BackupJob;
    signal: AbortSignal;
    timeoutMs: number;
}) {
    const { command, job, signal, timeoutMs } = props;
    const com = command.command.split(" ");
    const batchLogger = new BatchLogger(job);

    try {
        await nexec(com[0], com.slice(1), { onData: batchLogger.log, signal, timeoutMs });
        await batchLogger.finish();
    } catch (e) {
        await batchLogger.finish();
        await job.log(`error: ${e instanceof Error ? e.message : String(e)}`);
        throw e;
    }
}
