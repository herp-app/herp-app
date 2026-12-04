import type { IPatchClient, PatchResult, IMigrationOperationEvent, IAppInstallRun, IAppInstallStep, IAppInstallLogEntry, AppInstallStatus, AppInstallStepStatus } from "herp-types";
import type User from "../../user/User.js";
import Schema from "../../schemas/Schema.js";
import FieldUnknown from "../../fields/fields/FieldUnknown.js";
import SharedDocumentInstance from "../../sharedDocument/SharedDocumentInstance.js";
import { consoleError } from "../../utils/helper.js";

/**
 * @file The live document of a run (install, update, uninstall, core update, later activation of
 * features): the list of steps with their state, the applied operations and a log. An open browser
 * joins it over the socket and watches the run. The flows write to it through
 * `AppInstallDocumentService`. An install, update or activation that switches on features of other
 * apps shows one step more for their part (`stepsOfRun`).
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Socket namespace prefix — the frontend joins `/appInstall/<appHid>` (see IAppInstallRun). */
export const APP_INSTALL_DOCUMENT_PREFIX = "appInstall/";

/**
 * The steps every installation walks, in order.
 *
 * The container comes last, and that ordering is the point: a managed app's code runs for the
 * first time only once its configuration has been applied and its credentials are on disk. A
 * app the core does not run has nothing to start and skips it.
 */
export const INSTALL_STEPS: ReadonlyArray<{ key: string; label: string }> = [
    { key: "validation", label: "Checking the delivered configuration" },
    { key: "user", label: "App user and permissions" },
    { key: "configuration", label: "Bundle configuration" },
    { key: "migrations", label: "Shipped migrations" },
    { key: "credentials", label: "Handing over credentials" },
    { key: "container", label: "Starting the app" },
    { key: "nodeTypes", label: "Workflow node types" },
];

/**
 * The steps an update walks.
 *
 * Same shape as an installation, minus the app user — that exists already — with two
 * differences that carry the update's whole correctness. Migrations run *before* the
 * configuration: they are the history that brings the old installation forward (a rename acts on
 * the old shape), and the configuration then ensures the final state, which is mostly a no-op.
 * And the container is not replaced blindly: a candidate runs the new version next to the old
 * container first, and only once it has come up and reported itself is the old one swapped out.
 */
export const UPDATE_STEPS: ReadonlyArray<{ key: string; label: string }> = [
    { key: "validation", label: "Checking the delivered configuration" },
    { key: "migrations", label: "Shipped migrations" },
    { key: "configuration", label: "Bundle configuration" },
    { key: "permissions", label: "App permissions" },
    { key: "candidate", label: "Bringing up the new version" },
    { key: "swap", label: "Replacing the container" },
    { key: "nodeTypes", label: "Workflow node types" },
];

/**
 * The steps the later activation of features walks (configuration/activateFeatures.ts). It applies
 * the configuration of the selection and nothing else: no migration, no user, no container and no
 * node types. The labels are those of the install.
 */
export const ACTIVATION_STEPS: ReadonlyArray<{ key: string; label: string }> = [
    { key: "validation", label: "Checking the delivered configuration" },
    { key: "configuration", label: "Bundle configuration" },
];

/**
 * The step of an install, update or activation that switches on features of other installed apps
 * its units need (coActivation.ts). It comes right after the validation, so the other apps are
 * done before the run writes anything of its own.
 */
const DEPENDENCIES_STEP: { key: string; label: string } = { key: "dependencies", label: "Features of other apps" };

/**
 * The steps of a run, with the dependencies step right after the validation when the run switches
 * on features of other apps. A run that does not shows the steps as they are.
 */
export function stepsOfRun(steps: ReadonlyArray<{ key: string; label: string }>, switchesOnOtherApps: boolean): ReadonlyArray<{ key: string; label: string }> {
    if (!switchesOnOtherApps) {
        return steps;
    }
    const after = steps.findIndex((step) => step.key === "validation") + 1;
    return [...steps.slice(0, after), DEPENDENCIES_STEP, ...steps.slice(after)];
}

/**
 * The steps the core's own update walks.
 *
 * Shorter than an app's on purpose: the core delivers no bundle configuration and has no
 * app user, and its migrations run *inside* the candidate — the new code applies its own
 * history, which is the one thing the old code cannot do for it. The swap step never reaches
 * "done" in this document: the process that writes it is the one being replaced, and the UI
 * treats the connection loss during the swap as the restart phase it is.
 */
export const CORE_UPDATE_STEPS: ReadonlyArray<{ key: string; label: string }> = [
    { key: "validation", label: "Checking the reviewed package" },
    { key: "candidate", label: "Booting the new version (migrations run here)" },
    { key: "swap", label: "Replacing the core container" },
];

/**
 * The steps an uninstall walks — the installation backwards, each one tolerant of "already gone":
 * a retried uninstall finds no half-states, only work that is done or still to do. The record
 * flips last, the same discipline the install ends on: uninstalled means everything ran.
 */
export const UNINSTALL_STEPS: ReadonlyArray<{ key: string; label: string }> = [
    { key: "container", label: "Removing the container" },
    { key: "credentials", label: "Taking the credentials back" },
    { key: "access", label: "Removing user, role and api keys" },
    { key: "record", label: "Marking the app uninstalled" },
    { key: "nodeTypes", label: "Workflow node types" },
];

/** Keys the document publishes. A key missing here would silently never reach an observer. */
const PUBLISHED_KEYS = [
    "appHid",
    "appName",
    "status",
    "startedAt",
    "endedAt",
    "steps",
    "operations",
    "log",
    "error",
] as const;

/** How many log lines a run keeps — a large bundle produces one per operation. */
const LOG_LIMIT = 500;

class AppInstallDocumentSchema extends Schema {
    constructor() {
        super("ServiceInstallRun");
        for (const name of PUBLISHED_KEYS) {
            this.setField(name, new FieldUnknown({
                type: "field",
                bundle: BUNDLE,
                fieldType: "unknown",
                name,
                label: name,
                optional: true,
            }));
        }
    }
}

/**
 * The live document of one observed installation. Server-authoritative and read-only for clients:
 * a client patch is rejected and answered with a full resync — the installation is the only writer.
 */
export class AppInstallDocument extends SharedDocumentInstance {
    constructor(appHid: string) {
        super(`${APP_INSTALL_DOCUMENT_PREFIX}${appHid}`, new AppInstallDocumentSchema());
    }

    public override async patch(_patch: IPatchClient, user: User): Promise<PatchResult> {
        this.users.get(user._hid.toString())?.syncDocument();
        return "rejected";
    }
}

/**
 * Live view of app installations, following the workflow-job projection.
 *
 * Two lifetimes are deliberately different here. The *document* exists only while someone watches:
 * created on the first socket join, dropped when the last observer leaves. The *run state* is kept
 * per app beyond that — the last run stays available, so opening the page after an installation
 * finished still shows what happened and, more importantly, why it failed.
 *
 * Publishing never throws: a broken live view must not be able to break an installation.
 *
 * KNOWN LIMIT, inherited from the same pattern: this projection is process-local. Observers on
 * another api instance would not see these updates.
 */
class AppInstallDocumentService {
    private static instance: AppInstallDocumentService;

    private _documents: Map<string, AppInstallDocument> = new Map();
    private _runs: Map<string, IAppInstallRun> = new Map();

    public static getInstance(): AppInstallDocumentService {
        if (!AppInstallDocumentService.instance) {
            AppInstallDocumentService.instance = new AppInstallDocumentService();
        }
        return AppInstallDocumentService.instance;
    }

    private constructor() {}

    /** The live document for an app — created lazily on the first join. */
    public getOrCreate(appHid: string): AppInstallDocument {
        const existing = this._documents.get(appHid);
        if (existing) {
            return existing;
        }
        const doc = new AppInstallDocument(appHid);
        doc.onDelete(() => {
            this._documents.delete(appHid);
        });
        this._documents.set(appHid, doc);
        return doc;
    }

    /** The last known run of an app, if there was one. Used to seed a joining observer. */
    public getRun(appHid: string): IAppInstallRun | undefined {
        return this._runs.get(appHid);
    }

    /** True while at least one observer keeps the document alive. */
    public isObserved(appHid: string): boolean {
        return this._documents.has(appHid);
    }

    /** Begin a run, replacing whatever the previous one left behind. */
    public start(appHid: string, appName: string, steps: ReadonlyArray<{ key: string; label: string }> = INSTALL_STEPS): void {
        this._runs.set(appHid, {
            appHid,
            appName,
            status: "running",
            startedAt: Date.now(),
            steps: steps.map((step) => ({ ...step, status: "pending" as AppInstallStepStatus })),
            operations: { total: 0, done: 0, failed: 0 },
            log: [],
        });
        this._publish(appHid);
    }

    public setStep(appHid: string, key: string, status: AppInstallStepStatus, error?: string): void {
        this._update(appHid, (run) => {
            const step: IAppInstallStep | undefined = run.steps.find((entry) => entry.key === key);
            if (!step) { return; }
            step.status = status;
            if (status === "running") { step.startedAt = Date.now(); }
            if (status === "done" || status === "failed") { step.endedAt = Date.now(); }
            if (error) { step.error = error; }
        });
    }

    /** One applied migration operation, as reported by the executor. */
    public operation(appHid: string, event: IMigrationOperationEvent): void {
        this._update(appHid, (run) => {
            // Each migration reports its size with its first operation, so the total grows as
            // migrations start rather than needing to be announced separately.
            if (event.index === 1) {
                run.operations.total += event.total;
            }
            if (event.status === "failed") {
                run.operations.failed += 1;
            } else {
                run.operations.done += 1;
            }
            this._appendLog(run, {
                at: Date.now(),
                level: event.status === "failed" ? "error" : "info",
                message: event.status === "failed"
                    ? `${event.action} ${event.target} failed: ${event.error ?? "unknown reason"}`
                    : `${event.action} ${event.target}`.trim(),
            });
        });
    }

    public log(appHid: string, message: string, level: "info" | "error" = "info"): void {
        this._update(appHid, (run) => {
            this._appendLog(run, { at: Date.now(), level, message });
        });
    }

    public finish(appHid: string, status: AppInstallStatus, error?: string): void {
        this._update(appHid, (run) => {
            run.status = status;
            run.endedAt = Date.now();
            if (error) { run.error = error; }
            // Steps still marked running would otherwise spin forever in the UI after a failure
            // somewhere else in the installation.
            for (const step of run.steps) {
                if (step.status === "running") {
                    step.status = status === "done" ? "done" : "failed";
                    step.endedAt = Date.now();
                }
            }
        });
    }

    private _appendLog(run: IAppInstallRun, entry: IAppInstallLogEntry): void {
        run.log.push(entry);
        if (run.log.length > LOG_LIMIT) {
            run.log.splice(0, run.log.length - LOG_LIMIT);
        }
    }

    private _update(appHid: string, mutate: (run: IAppInstallRun) => void): void {
        const run = this._runs.get(appHid);
        if (!run) {
            return;
        }
        try {
            mutate(run);
        } catch (e) {
            consoleError("AppInstallDocumentService: updating the run failed", e);
            return;
        }
        this._publish(appHid);
    }

    /** Mirror the run into its document. No-op while nobody watches. */
    private _publish(appHid: string): void {
        try {
            const doc = this._documents.get(appHid);
            const run = this._runs.get(appHid);
            if (!doc || !run) {
                return;
            }
            // Structured clone: the document keeps the values, the run stays ours to mutate.
            doc.applyServerUpdate(JSON.parse(JSON.stringify(run)));
        } catch (e) {
            consoleError(`AppInstallDocumentService: publishing ${appHid} failed`, e);
        }
    }
}

export default AppInstallDocumentService;
