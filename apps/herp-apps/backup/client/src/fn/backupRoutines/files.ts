import BackupJob from "../../BackupJob";
import { IBackup, IBackupFiles } from "../../types";
import nexec from "../../utils/exec";

export default async function files(props: {
    fileBackup: IBackupFiles;
    backup: IBackup;
    job: BackupJob;
    backupName: string;
    signal: AbortSignal;
    timeoutMs: number;
}) {
    const { fileBackup, backup, job, backupName, signal, timeoutMs } = props;
    let progress = "";
    let accessKey = "";
    if (backup.storage.storageType.s3) {
        const s3 = backup.storage.storageType.s3;
        accessKey = `:s3,provider=Ceph,access_key_id='${s3.accessKeyId}',secret_access_key='${s3.secretAccessKey}',endpoint='${s3.endpoint}'`;
    }
    if (backup.storage.storageType.smb) {
        const smb = backup.storage.storageType.smb;
        accessKey = `:smb,host='${smb.host}',user='${smb.user}',pass='${smb.pass}'`;
    }

    try {
        await nexec(
            "docker",
            [
                "run",
                "--rm",
                "--name",
                backupName,
                "-v",
                `${fileBackup.filePathClient}:/data`,
                "-i",
                "rclone/rclone",
                "copy",
                "-P",
                "/data",
                `${accessKey}:${fileBackup.filePathServer}`,
                "--create-empty-src-dirs",
                // Filesystem bookkeeping, not data: every mount point has one, it is root-only, and
                // rclone fails the whole run over it (exit 6) after copying everything else. The
                // trailing slash makes it a directory pattern, so rclone prunes it instead of
                // opening it. No quotes — spawn passes each element as one argument, unshelled.
                "--exclude",
                "/lost+found/",
            ],
            {
                signal,
                timeoutMs,
                dockerName: backupName,
                onData: async (data) => {
                    if (data.startsWith("Transferred:")) {
                        const splitted = data.split(",");
                        if (splitted[1] !== progress) {
                            progress = splitted[1];
                            const eta = data.match(/ETA\s+((\d+)(s|m|h))*/);
                            await job.log(`${progress}, ${eta ? `Estimated remaining: ${eta[0]}` : ""}`);
                        }
                    }
                },
                onError: (error) => {
                    if (error.includes('"/config/rclone/rclone.conf" not found - using defaults')) {
                        return false;
                    }
                    return true;
                },
            },
        );
        await job.log("100%");
    } catch (e) {
        await job.log(`error: ${e instanceof Error ? e.message : String(e)}`);
        throw e;
    }
}
