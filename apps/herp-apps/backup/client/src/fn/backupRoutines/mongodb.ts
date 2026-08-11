import BackupJob from "../../BackupJob";
import { IBackupMongoDb } from "../../types";
import BatchLogger from "../../utils/BatchLogger";
import nexec from "../../utils/exec";

export default async function mongodb(props: {
    mongoBackup: IBackupMongoDb;
    job: BackupJob;
    backupName: string;
    signal: AbortSignal;
    timeoutMs: number;
}) {
    const { mongoBackup, job, backupName, signal, timeoutMs } = props;
    const batchLogger = new BatchLogger(job);
    const dumpFolder = mongoBackup.path + "/dump";
    const opts = { signal, timeoutMs };

    try {
        // Create dump folder and make it writable from the container user.
        await nexec("mkdir", ["-p", dumpFolder], opts);
        await nexec("chmod", ["-R", "777", dumpFolder], opts);

        // Perform dump
        await nexec(
            "docker",
            [
                "run",
                "--rm",
                "--name",
                backupName,
                "-v",
                `${dumpFolder}:/dump`,
                `mongo:${mongoBackup.tag}`,
                "mongodump",
                "--host",
                `"${mongoBackup.host}"`,
                "--port",
                mongoBackup.port.toString(),
                ...(mongoBackup.user && mongoBackup.pass
                    ? [
                          `--username`,
                          `"${mongoBackup.user}"`,
                          `--password`,
                          `"${mongoBackup.pass}"`,
                          `--authenticationDatabase`,
                          `"admin"`,
                      ]
                    : []),
                ...(mongoBackup.collection
                    ? mongoBackup.collection
                          .split(",")
                          .map((c) => [c.startsWith("!") ? `--excludeCollection` : `--collection`, `"${c}"`])
                          .reduce((a, b) => [...a, ...b])
                    : []),
            ],
            {
                ...opts,
                dockerName: backupName,
                onData: batchLogger.log,
                onError: (error) => {
                    const today = new Date();
                    if (error.includes(`${today.getFullYear()}-${("0" + (today.getMonth() + 1)).slice(-2)}`) || error.includes("WARNING")) {
                        batchLogger.log(error);
                        return false;
                    }
                    return true;
                },
            },
        );
        await batchLogger.finish();

        // Tar and compress dump
        const today = new Date();
        await nexec(
            "tar",
            [
                "fcz",
                `${mongoBackup.path}/${mongoBackup.backupName}-${today.getFullYear()}-${("0" + (today.getMonth() + 1)).slice(-2)}-${today.getDate()}--${today.getHours()}-${today.getMinutes()}.tar.gz`,
                "-C",
                dumpFolder,
                ".",
            ],
            {
                ...opts,
                onData: batchLogger.log,
                onError: (error) => {
                    if (error.includes("Removing leading")) return false;
                    return true;
                },
            },
        );

        // Remove dump folder
        await nexec("rm", ["-R", dumpFolder], { ...opts, onData: batchLogger.log });
        await batchLogger.finish();
    } catch (e) {
        await batchLogger.finish();
        await job.log(`error: ${e instanceof Error ? e.message : String(e)}`);
        throw e;
    }
}
