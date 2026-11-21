import type { ISchema } from "../../../schemas/ISchema.js";
import type { IAppNodeRequest, IAppNodeResponse, IWorkflowIterationStep } from "herp-types";
import type { IAppNodeEndpoint } from "../../../apps/model/App.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { createHmac } from "crypto";
import Axios from "axios";
import * as Configs from "../../../../serverconfig/index.js";
import { WorkflowNodeType } from "../NodeType.js";
import { APP_CALLER_HEADER, APP_USER_TOKEN_HEADER, TENANT_HEADER } from "herp-types/utils";
import { mintUserToken, nodeUserTokenTtlSeconds } from "../../../apps/delegation/userDelegation.js";
import { ambientTenant } from "./nodeInputs.js";

/**
 * @file The engine's executor for nodes an app provides: POSTs config and resolved inputs to the
 * app's node route — with the job's user and tenant as headers (and, for an app granted actAsUser,
 * a short-lived token of that user) and a key that is stable across re-runs — and publishes the
 * outputs or parks the job for an async completion.
 */

/**
 * @file Generic executor of app-provided workflow node types: POSTs config and resolved inputs to
 * the app's node endpoint (sync outputs or async suspend on a callback token), with an
 * idempotency key per job, node and loop iteration path.
 */

const DEFAULT_TIMEOUT_MS = 30_000;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);

/** Longest app error text carried into a job's failure — the job error is a
 *  one-line summary, not a log. */
const MAX_REASON_LENGTH = 300;

/**
 * The reason an app gave for a failed node request: fastify's error body
 * (`{ message }`), an `{ error }` body, or a plain-text answer. Undefined when
 * the body says nothing readable.
 */
export function appErrorReason(body: unknown): string | undefined {
    let reason: unknown;
    if (isPlainObject(body)) { reason = body.message ?? body.error; } else if (typeof body === "string") { reason = body; }
    if (typeof reason !== "string") { return undefined; }
    const trimmed = reason.trim();
    if (trimmed.length === 0) { return undefined; }
    return trimmed.length > MAX_REASON_LENGTH ? `${trimmed.slice(0, MAX_REASON_LENGTH)}…` : trimmed;
}

/**
 * The idempotency key an app deduplicates side effects with (print once,
 * mail once): `<jobId>:<nodeId>` outside loops and inside loops one
 * `:<containerId>[<pass>]` segment per level, outermost first, e.g.
 * `WorkflowJob.65f…:plan:positions[3]:steps[2]`. A single loop level gives the
 * same key as before nested loops existed (`<jobId>:<nodeId>:<containerId>[<pass>]`).
 * Every pass of every loop level gets its own key, and a re-run after a
 * reclaim reproduces it (the path only depends on the pass indices). Container
 * ids are percent-encoded, so each level stays one URL- and header-safe segment.
 */
export function appNodeIdempotencyKey(jobId: string, nodeId: string, iterationPath?: ReadonlyArray<IWorkflowIterationStep>): string {
    const levels = (iterationPath ?? []).map(step => `:${encodeURIComponent(step.containerId)}[${step.iteration}]`);
    return `${jobId}:${nodeId}${levels.join("")}`;
}

/**
 * Generic executor for app-provided node types: one instance per
 * app `node` endpoint, registered dynamically from the app
 * registry (NodeTypeService.registerAppNodeTypes). Executes by POSTing
 * config + resolved inputs to the app; sync responses publish their
 * outputs immediately, async ones suspend on a correlation token the app
 * presents to the resume endpoint when done.
 *
 * The wire contract (IAppNodeRequest/IAppNodeResponse and the
 * endpoint declaration IAppNodeEndpoint) is shared via herp-types so
 * app authors and the engine compile against the same shape.
 */
export class AppNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta;
    // `declare`: re-declared (not re-emitted) so the constructor may assign
    // the readonly schemas the endpoint delivers at runtime.
    declare public readonly configurationSchema?: ISchema;
    declare public readonly inputSchema?: ISchema;
    declare public readonly outputSchema?: ISchema;
    declare public readonly outputSchemaFrom?: Record<string, string>;

    /** Hid of the providing app: the record a user token is minted for. */
    public readonly appHid: string;

    private readonly _host: string;
    private readonly _port: number;
    private readonly _endpoint: IAppNodeEndpoint;

    constructor(args: {
        appHid: string;
        appName: string;
        host: string;
        port: number;
        endpoint: IAppNodeEndpoint;
    }) {
        super();
        this.appHid = args.appHid;
        this._host = args.host;
        this._port = args.port;
        this._endpoint = args.endpoint;
        this.meta = {
            // endpoint.path starts with "/", so the id reads
            // "workflow/app/<appName></path>".
            id: `workflow/app/${args.appName}${args.endpoint.path}`,
            group: "app",
            // The endpoint's own presentation wins (apps declare
            // label/description/icon via the SDK's node API); the derived
            // strings stay the fallback for raw hand-written endpoints.
            label: args.endpoint.label ?? `${args.appName}: ${args.endpoint.path}`,
            description: args.endpoint.description
                ?? `App node provided by "${args.appName}" at ${args.host}:${args.port}`,
            icon: args.endpoint.icon ?? "cloud",
        };
        this.configurationSchema = args.endpoint.configuration;
        this.inputSchema = args.endpoint.inputs;
        this.outputSchema = args.endpoint.outputs;
        this.outputSchemaFrom = args.endpoint.outputSchemaFrom;
    }

    public async execute({ jobId, node, config, inputs, context, resuming, resumePayload, log, user, iterationPath }: INodeExecuteArgs): Promise<INodeOutcome> {
        if (resuming && resumePayload !== undefined) {
            // Async completion: the app called the resume endpoint with
            // the correlation token; its payload becomes the node's outputs.
            return { outputs: resumePayload };
        }
        // resuming with resumePayload === undefined = payload-less wake
        // (JobStore.wake, admin): the app never delivered outputs — fall
        // through and re-issue the call. Safe: the idempotencyKey and the
        // callback token are stable across re-runs, so the app
        // deduplicates side effects and its callback still matches the
        // re-persisted suspend. A legitimate empty resume arrives as {}.

        // Stable over re-runs after a reclaim (same job, same node, same
        // iteration path) — the app deduplicates side effects (print once,
        // mail once) with it. Inside a loop the same node runs once per pass,
        // so every enclosing pass belongs in it: otherwise every pass after
        // the first would look like a re-run.
        const idempotencyKey = appNodeIdempotencyKey(jobId, node.id, iterationPath);
        // Deterministic per (jobId, nodeId) but unguessable without the
        // server secret: a re-execution after a reclaim (crash before the
        // suspend was persisted) reissues the SAME token, so a deduplicating
        // async app's callback with the originally delivered token still
        // matches the persisted wait state. Safe because each node id
        // suspends at most once per job (done nodes never re-execute and the
        // wait state is consumed atomically on resume). Loop bodies never
        // suspend (an async answer fails the iteration), so the token needs
        // no iteration path.
        const token = createHmac("sha256", Configs.getServerConfigs().jwtSecret)
            .update(`workflow-callback:${jobId}:${node.id}`)
            .digest("hex");
        const url = `http://${this._host}:${this._port}${this._endpoint.path}`;
        const body: IAppNodeRequest = {
            jobId,
            nodeId: node.id,
            idempotencyKey,
            config,
            inputs,
            callback: { jobId, token },
        };

        // axios treats 0 as "no timeout" — non-positive declared
        // timeouts fall back to the default instead of hanging a
        // runner slot forever.
        const timeoutMs = this._endpoint.timeout && this._endpoint.timeout > 0 ? this._endpoint.timeout : DEFAULT_TIMEOUT_MS;
        let response;
        try {
            // The job's identity (runAs, else the user who triggered it) travels along the way
            // the proxy forwards a request's user, so the app can act in that name — a
            // calculation result of a workflow run names the person who saved, not the app.
            const caller = user?._hid ? String(user._hid) : undefined;
            // The job's tenant travels the same way: everything the app reads and writes for this
            // job belongs to it, and the SDK runs the handler in it — no node input to forget.
            const tenant = ambientTenant(context);
            // An app granted actAsUser acts as the job's user: the token lives the call's timeout plus a
            // grace minute (at most an hour); an async node keeps the one of its first call.
            const userToken = mintUserToken({ user, app: this.appHid, ttlSeconds: nodeUserTokenTtlSeconds(timeoutMs) });
            const headers = {
                ...(caller ? { [APP_CALLER_HEADER]: caller } : {}),
                ...(tenant ? { [TENANT_HEADER]: tenant } : {}),
                ...(userToken ? { [APP_USER_TOKEN_HEADER]: userToken } : {}),
            };
            response = await Axios.post<IAppNodeResponse>(url, body, {
                ...(Object.keys(headers).length > 0 ? { headers } : {}),
                timeout: timeoutMs,
            });
        } catch (e) {
            // HTTP error or timeout → the node fails with a clear message.
            if (Axios.isAxiosError(e)) {
                const status = e.response?.status;
                // The app's own reason ("Gotenberg is not reachable", "template has no blocks")
                // is the part an author can act on — a bare status code sends them to the
                // app's container logs instead.
                const reason = appErrorReason(e.response?.data);
                throw new Error(status !== undefined
                    ? `App node request to ${url} failed with HTTP ${status}${reason ? `: ${reason}` : ""}`
                    : `App node request to ${url} failed: ${e.message}`);
            }
            throw e;
        }

        if (response.status === 202 || (isPlainObject(response.data) && response.data.async === true)) {
            // The app works asynchronously: park the job; the token gates
            // the later resume call (POST /api/workflows/jobs/:jobId/resume).
            // A callback that arrives before the park is persisted is
            // buffered by JobStore.resume and applied by JobStore.suspend.
            log("info", `App accepted async execution (idempotencyKey ${idempotencyKey})`);
            return { suspend: { reason: "callback", token } };
        }

        // Validate the wire shape: a non-JSON body (axios leaves it a string)
        // or a non-object `outputs` would corrupt the persisted job context —
        // fail the node loudly instead.
        if (response.data !== undefined && response.data !== null && !isPlainObject(response.data)) {
            throw new Error(`App node response from ${url} is not a JSON object`);
        }
        const outputs = response.data?.outputs ?? {};
        if (!isPlainObject(outputs)) {
            throw new Error(`App node response from ${url} has a non-object "outputs" field`);
        }
        return { outputs };
    }
}
