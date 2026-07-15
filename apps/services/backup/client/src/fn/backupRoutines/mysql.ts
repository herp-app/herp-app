import { createWriteStream } from "node:fs";
import BackupJob from "../../BackupJob";
import { IBackupMySqlDb } from "../../types";
import BatchLogger from "../../utils/BatchLogger";
import nexec from "../../utils/exec";

export default async function mysql(props: {
    mysqlBackup: IBackupMySqlDb;
    job: BackupJob;
    backupName: string;
    signal: AbortSignal;
    timeoutMs: number;
}) {
    const { mysqlBackup, job, backupName, signal, timeoutMs } = props;
    const batchLogger = new BatchLogger(job);
    const opts = { signal, timeoutMs };

    const dumpFolder = mysqlBackup.path;
    const today = new Date();

    try {
        await nexec("mkdir", ["-p", dumpFolder], opts);
        await nexec("chmod", ["-R", "777", dumpFolder], opts);

        // Dump mysql data to a file
        const sqlFileName = `${mysqlBackup.backupName}-${today.getFullYear()}-${("0" + (today.getMonth() + 1)).slice(-2)}-${today.getDate()}--${today.getHours()}-${today.getMinutes()}.sql`;
        const backupPathWithFileName = `${dumpFolder}/${sqlFileName}`;
        const writeStream = createWriteStream(backupPathWithFileName);

        await nexec(
            "docker",
            [
                "run",
                "--rm",
                "--name",
                backupName,
                `mariadb:${mysqlBackup.tag}`,
                "mysqldump",
                "--all-databases",
                `-h`,
                `${mysqlBackup.host}`,
                "-P",
                mysqlBackup.port.toString(),
                ...(mysqlBackup.user && mysqlBackup.password ? [`-u${mysqlBackup.user}`, `-p${mysqlBackup.password}`] : []),
            ],
            {
                ...opts,
                dockerName: backupName,
                pipe: [
                    (p) => {
                        p.on("finish", async function () {
                            await job.log("Done mysql");
                        }).on("error", (err: unknown) => {
                            console.log(err);
                        });
                    },
                    writeStream,
                ],
            },
        );

        // Tar and compress dump
        await nexec(
            "tar",
            ["fcz", `${backupPathWithFileName}.tar.gz`, "-C", dumpFolder, sqlFileName],
            {
                ...opts,
                onData: batchLogger.log,
                onError: (error) => {
                    if (error.includes("Removing leading")) return false;
                    return true;
                },
            },
        );

        // Remove uncompressed file
        await nexec("rm", ["-R", backupPathWithFileName], { ...opts, onData: batchLogger.log });
        await batchLogger.finish();
    } catch (e) {
        await batchLogger.finish();
        await job.log(`error: ${e instanceof Error ? e.message : String(e)}`);
        throw e;
    }
}
