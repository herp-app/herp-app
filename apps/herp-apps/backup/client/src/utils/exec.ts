import { ChildProcessWithoutNullStreams, spawn } from "child_process";
import Config from "../config";

export type ExecProps = {
    onData?: (data: string) => void;
    /** Return false to treat a stderr line as benign; otherwise it is collected. */
    onError?: (error: string) => boolean;
    pipe?: [
        pipe: (pipe: any) => void,
        destination: any,
        options?: { end?: boolean | undefined },
    ];
    /** Hard timeout in ms; on expiry the process (and docker container) is killed. */
    timeoutMs?: number;
    /** Aborts the running process when fired (job cancellation / shutdown). */
    signal?: AbortSignal;
    /** Name of the docker container started by this step, killed on abort/timeout. */
    dockerName?: string;
};

/** Wrap a host command with nsenter when running inside the privileged container. */
function spawnHost(command: string, args: string[]): ChildProcessWithoutNullStreams {
    if (Config.isDocker) {
        return spawn("nsenter", ["-t", "1", "-m", "-u", "-n", "-i", command, ...args]);
    }
    return spawn(command, args);
}

/** Best-effort kill of a named docker container left behind by a step. */
function killContainer(name: string): void {
    try {
        const killer = spawnHost("docker", ["kill", name]);
        killer.on("error", () => {});
    } catch {
        /* ignore */
    }
}

/**
 * Run a host command and resolve only on a clean (exit code 0) completion.
 * Fixes the previous behaviour that rejected on any stderr line and ignored
 * the exit code entirely. Supports timeouts and cooperative cancellation, and
 * tears down the docker container the step started so nothing leaks.
 */
export default async function exec(command: string, args: string[], props: ExecProps): Promise<void> {
    const { onData, onError, pipe, timeoutMs, signal, dockerName } = props;

    return new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
            if (dockerName) killContainer(dockerName);
            return reject(new Error("aborted before start"));
        }

        const child = spawnHost(command, args);
        const errorLines: string[] = [];
        let settled = false;
        let timer: NodeJS.Timeout | undefined;

        const cleanup = () => {
            if (timer) clearTimeout(timer);
            if (signal) signal.removeEventListener("abort", onAbort);
        };

        const kill = (reason: string) => {
            if (settled) return;
            if (dockerName) killContainer(dockerName);
            try {
                child.kill("SIGTERM");
            } catch {
                /* ignore */
            }
            // Escalate if it does not exit promptly.
            setTimeout(() => {
                try {
                    child.kill("SIGKILL");
                } catch {
                    /* ignore */
                }
            }, 5000);
            settled = true;
            cleanup();
            reject(new Error(reason));
        };

        const onAbort = () => kill("aborted");

        if (timeoutMs && timeoutMs > 0) {
            timer = setTimeout(() => kill(`timeout after ${Math.round(timeoutMs / 1000)}s`), timeoutMs);
        }
        if (signal) signal.addEventListener("abort", onAbort, { once: true });

        child.stdout.on("data", (data) => {
            if (onData) onData(data.toString());
        });

        if (pipe) {
            const p = child.stdout.pipe(pipe[1], pipe[2]);
            pipe[0](p);
        }

        child.stderr.on("data", (data) => {
            const line = data.toString();
            // onError returning false marks the line benign (e.g. progress on stderr).
            if (onError && !onError(line)) return;
            errorLines.push(line);
        });

        child.on("error", (err) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(err);
        });

        child.on("close", (code) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (code === 0) {
                resolve();
            } else {
                const detail = errorLines.join("").trim();
                reject(new Error(`exit code ${code}${detail ? `: ${detail}` : ""}`));
            }
        });
    });
}
