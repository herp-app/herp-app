import type { IPatchClient, PatchResult, IMigrationOperationEvent, IServiceInstallRun, IServiceInstallStep, IServiceInstallLogEntry, ServiceInstallStatus, ServiceInstallStepStatus } from "herp-types";
import type User from "../user/User.js";
import Schema from "../schemas/Schema.js";
import FieldUnknown from "../fields/fields/FieldUnknown.js";
import SharedDocumentInstance from "../sharedDocument/SharedDocumentInstance.js";
import { consoleError } from "../utils/helper.js";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Socket namespace prefix — the frontend joins `/serviceInstall/<microserviceHid>`. */
export const SERVICE_INSTALL_DOCUMENT_PREFIX = "serviceInstall/";

/**
 * The steps every installation walks, in order.
 *
 * The container comes last, and that ordering is the point: a managed service's code runs for the
 * first time only once its configuration has been applied and its credentials are on disk. A
 * service the core does not run has nothing to start and skips it.
 */
export const INSTALL_STEPS: ReadonlyArray<{ key: string; label: string }> = [
    { key: "validation", label: "Checking the delivered configuration" },
    { key: "user", label: "Service user and permissions" },
    { key: "configuration", label: "Bundle configuration" },
    { key: "migrations", label: "Shipped migrations" },
    { key: "credentials", label: "Handing over credentials" },
    { key: "container", label: "Starting the service" },
    { key: "nodeTypes", label: "Workflow node types" },
];

/**
 * The steps an update walks.
 *
 * Same shape as an installation, minus the service user — that exists already — with two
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
    { key: "permissions", label: "Service permissions" },
    { key: "candidate", label: "Bringing up the new version" },
    { key: "swap", label: "Replacing the container" },
    { key: "nodeTypes", label: "Workflow node types" },
];

/**
 * The steps the core's own update walks.
 *
 * Shorter than a service's on purpose: the core delivers no bundle configuration and has no
 * service user, and its migrations run *inside* the candidate — the new code applies its own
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
    { key: "record", label: "Marking the service uninstalled" },
    { key: "nodeTypes", label: "Workflow node types" },
];

/** Keys the document publishes. A key missing here would silently never reach an observer. */
const PUBLISHED_KEYS = [
    "serviceHid",
    "serviceName",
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

class ServiceInstallDocumentSchema extends Schema {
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
export class ServiceInstallDocument extends SharedDocumentInstance {
    constructor(serviceHid: string) {
        super(`${SERVICE_INSTALL_DOCUMENT_PREFIX}${serviceHid}`, new ServiceInstallDocumentSchema());
    }

    public override patch(_patch: IPatchClient, user: User): PatchResult {
        this.users.get(user._hid.toString())?.syncDocument();
        return "rejected";
    }
}

/**
 * Live view of service installations, following the workflow-job projection.
 *
 * Two lifetimes are deliberately different here. The *document* exists only while someone watches:
 * created on the first socket join, dropped when the last observer leaves. The *run state* is kept
 * per service beyond that — the last run stays available, so opening the page after an installation
 * finished still shows what happened and, more importantly, why it failed.
 *
 * Publishing never throws: a broken live view must not be able to break an installation.
 *
 * KNOWN LIMIT, inherited from the same pattern: this projection is process-local. Observers on
 * another api instance would not see these updates.
 */
class ServiceInstallDocumentService {
    private static instance: ServiceInstallDocumentService;

    private _documents: Map<string, ServiceInstallDocument> = new Map();
    private _runs: Map<string, IServiceInstallRun> = new Map();

    public static getInstance(): ServiceInstallDocumentService {
        if (!ServiceInstallDocumentService.instance) {
            ServiceInstallDocumentService.instance = new ServiceInstallDocumentService();
        }
        return ServiceInstallDocumentService.instance;
    }

    private constructor() {}

    /** The live document for a service — created lazily on the first join. */
    public getOrCreate(serviceHid: string): ServiceInstallDocument {
        const existing = this._documents.get(serviceHid);
        if (existing) {
            return existing;
        }
        const doc = new ServiceInstallDocument(serviceHid);
        doc.onDelete(() => {
            this._documents.delete(serviceHid);
        });
        this._documents.set(serviceHid, doc);
        return doc;
    }

    /** The last known run of a service, if there was one. Used to seed a joining observer. */
    public getRun(serviceHid: string): IServiceInstallRun | undefined {
        return this._runs.get(serviceHid);
    }

    /** True while at least one observer keeps the document alive. */
    public isObserved(serviceHid: string): boolean {
        return this._documents.has(serviceHid);
    }

    /** Begin a run, replacing whatever the previous one left behind. */
    public start(serviceHid: string, serviceName: string, steps: ReadonlyArray<{ key: string; label: string }> = INSTALL_STEPS): void {
        this._runs.set(serviceHid, {
            serviceHid,
            serviceName,
            status: "running",
            startedAt: Date.now(),
            steps: steps.map((step) => ({ ...step, status: "pending" as ServiceInstallStepStatus })),
            operations: { total: 0, done: 0, failed: 0 },
            log: [],
        });
        this._publish(serviceHid);
    }

    public setStep(serviceHid: string, key: string, status: ServiceInstallStepStatus, error?: string): void {
        this._update(serviceHid, (run) => {
            const step: IServiceInstallStep | undefined = run.steps.find((entry) => entry.key === key);
            if (!step) return;
            step.status = status;
            if (status === "running") step.startedAt = Date.now();
            if (status === "done" || status === "failed") step.endedAt = Date.now();
            if (error) step.error = error;
        });
    }

    /** One applied migration operation, as reported by the executor. */
    public operation(serviceHid: string, event: IMigrationOperationEvent): void {
        this._update(serviceHid, (run) => {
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

    public log(serviceHid: string, message: string, level: "info" | "error" = "info"): void {
        this._update(serviceHid, (run) => {
            this._appendLog(run, { at: Date.now(), level, message });
        });
    }

    public finish(serviceHid: string, status: ServiceInstallStatus, error?: string): void {
        this._update(serviceHid, (run) => {
            run.status = status;
            run.endedAt = Date.now();
            if (error) run.error = error;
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

    private _appendLog(run: IServiceInstallRun, entry: IServiceInstallLogEntry): void {
        run.log.push(entry);
        if (run.log.length > LOG_LIMIT) {
            run.log.splice(0, run.log.length - LOG_LIMIT);
        }
    }

    private _update(serviceHid: string, mutate: (run: IServiceInstallRun) => void): void {
        const run = this._runs.get(serviceHid);
        if (!run) {
            return;
        }
        try {
            mutate(run);
        } catch (e) {
            consoleError("ServiceInstallDocumentService: updating the run failed", e);
            return;
        }
        this._publish(serviceHid);
    }

    /** Mirror the run into its document. No-op while nobody watches. */
    private _publish(serviceHid: string): void {
        try {
            const doc = this._documents.get(serviceHid);
            const run = this._runs.get(serviceHid);
            if (!doc || !run) {
                return;
            }
            // Structured clone: the document keeps the values, the run stays ours to mutate.
            doc.applyServerUpdate(JSON.parse(JSON.stringify(run)));
        } catch (e) {
            consoleError(`ServiceInstallDocumentService: publishing ${serviceHid} failed`, e);
        }
    }
}

export default ServiceInstallDocumentService;
