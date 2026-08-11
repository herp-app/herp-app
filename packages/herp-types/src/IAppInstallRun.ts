/**
 * The live state of one app installation.
 *
 * Published as a SharedDocument under `appInstall/<appHid>` while an installation runs,
 * so the operator watches it happen instead of waiting on a spinner — and a second administrator
 * opening the page sees that an installation is already under way.
 *
 * The document is observational: the installation itself stays a normal request and still answers
 * with its result. Keyed by app rather than by run, because the UI has to be able to join
 * *before* triggering — waiting for a run id would leave exactly the first, most interesting moments
 * unobserved.
 */

export type AppInstallStatus = "running" | "done" | "failed";

export type AppInstallStepStatus = "pending" | "running" | "done" | "failed";

export interface IAppInstallStep {
    /** Stable key, e.g. "configuration" — the UI translates the label, not this. */
    key: string;
    label: string;
    status: AppInstallStepStatus;
    /** Epoch milliseconds; a plain number survives the document wire unchanged. */
    startedAt?: number;
    endedAt?: number;
    error?: string;
}

export interface IAppInstallLogEntry {
    at: number;
    level: "info" | "error";
    message: string;
}

export interface IAppInstallRun {
    appHid: string;
    appName: string;
    status: AppInstallStatus;
    startedAt: number;
    endedAt?: number;
    steps: Array<IAppInstallStep>;
    /** Progress of the configuration step, which is the long one. */
    operations: {
        total: number;
        done: number;
        failed: number;
    };
    log: Array<IAppInstallLogEntry>;
    /** Set when the run failed — the same message the request answers with. */
    error?: string;
}
