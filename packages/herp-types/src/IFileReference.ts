/**
 * How a FILE travels through a workflow job without the bytes travelling with
 * it. A job context is persisted (Mongo) and re-read on every step, so a
 * rendered document inlined as base64 would bloat every job document of every
 * run — a handful of PDFs per batch is enough to make job storage the
 * bottleneck. So an app node publishes a small REFERENCE and the core fetches
 * the bytes exactly once, when a node actually needs them (Add asset).
 *
 * Three shapes, one mixed input: authors bind `{{context(nodes:/render/pdf;)}}`
 * and never pick a variant.
 *
 * @file The file-reference wire contract between producing nodes (app nodes, the core's capture
 * task nodes) and the core's Add-asset node: app-parked files, inline payloads and files parked at
 * a workflow user task.
 */

/** Discriminators of {@link IFileReference} — the wire contract between an app
 *  node's outputs and the core's Add-asset node. */
export const FILE_REFERENCE_KINDS = {
    /** Bytes park in the producing app and are fetched over the internal network. */
    app: 'appFile',
    /** Bytes ride along base64-encoded — small payloads only. */
    inline: 'inlineFile',
    /** Bytes were uploaded to a workflow user task and park in the core's blob store. */
    task: 'taskFile',
} as const;

/** Header carrying {@link IAppFileReference.token} on the core's fetch. */
export const APP_FILE_TOKEN_HEADER = 'x-herp-file-token';

/** Route prefix the SDK serves parked app files under (`<prefix>/:id`). */
export const APP_FILE_ROUTE_PREFIX = '/files';

/**
 * A file parked in an app, fetched by the core over the container network
 * (`http://<app.host>:<app.port><path>`) — the same reachability `AppNode`
 * already relies on. The `token` is the app's own per-file secret: the core
 * presents it on the fetch, so a leaked id alone hands nothing out, and no
 * shared secret between core and app is needed.
 */
export interface IAppFileReference {
    kind: typeof FILE_REFERENCE_KINDS.app;
    /** `IApp.name` of the producing app — resolved to host/port through the
     *  app registry, so only INSTALLED apps can ever be fetched from. */
    app: string;
    /** Fetch path on the app, including its id segment. */
    path: string;
    /** Per-file bearer secret, presented in {@link APP_FILE_TOKEN_HEADER}. */
    token: string;
    filename: string;
    contentType?: string;
    size?: number;
    /** ISO timestamp after which the app drops the bytes. */
    expiresAt?: string;
}

/** A file carried inline, base64 or data URI. For small payloads (a generated
 *  CSV, a QR png) where parking bytes would be more machinery than value. */
export interface IInlineFileReference {
    kind: typeof FILE_REFERENCE_KINDS.inline;
    filename: string;
    contentType?: string;
    /** base64, with or without a `data:<type>;base64,` prefix. */
    data: string;
}

/**
 * A file an assignee uploaded to a workflow user task (Capture photo node). The bytes park in the
 * core's own blob store, listed on the task record, until the task's job ends; the core reads them
 * itself, so no token is needed. Add asset accepts it only inside the job that owns the task.
 */
export interface ITaskFileReference {
    kind: typeof FILE_REFERENCE_KINDS.task;
    /** Hid of the workflow user task the file was uploaded to. */
    task: string;
    /** Id of the file within that task. */
    file: string;
    filename: string;
    contentType?: string;
    size?: number;
}

export type IFileReference = IAppFileReference | IInlineFileReference | ITaskFileReference;
