import type { ISchema } from "../../../schemas/ISchema.js";
import type { IServiceNodeRequest, IServiceNodeResponse } from "herp-types";
import type { IServiceNodeEndpoint } from "../../../microservices/Microservice.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { createHmac } from "crypto";
import Axios from "axios";
import * as Configs from "../../../../serverconfig/index.js";
import { WorkflowNodeType } from "../NodeType.js";

const DEFAULT_TIMEOUT_MS = 30_000;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Generic executor for service-provided node types: one instance per
 * microservice `node` endpoint, registered dynamically from the service
 * registry (NodeTypeService.registerServiceNodeTypes). Executes by POSTing
 * config + resolved inputs to the service; sync responses publish their
 * outputs immediately, async ones suspend on a correlation token the service
 * presents to the resume endpoint when done.
 *
 * The wire contract (IServiceNodeRequest/IServiceNodeResponse and the
 * endpoint declaration IServiceNodeEndpoint) is shared via herp-types so
 * service authors and the engine compile against the same shape.
 */
export class ServiceNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta;
    // `declare`: re-declared (not re-emitted) so the constructor may assign
    // the readonly schemas the endpoint delivers at runtime.
    declare public readonly configurationSchema?: ISchema;
    declare public readonly inputSchema?: ISchema;
    declare public readonly outputSchema?: ISchema;

    /** Hid of the providing microservice (traceability/debugging). */
    public readonly microserviceHid: string;

    private readonly _host: string;
    private readonly _port: number;
    private readonly _endpoint: IServiceNodeEndpoint;

    constructor(args: {
        microserviceHid: string;
        serviceName: string;
        host: string;
        port: number;
        endpoint: IServiceNodeEndpoint;
    }) {
        super();
        this.microserviceHid = args.microserviceHid;
        this._host = args.host;
        this._port = args.port;
        this._endpoint = args.endpoint;
        this.meta = {
            // endpoint.path starts with "/", so the id reads
            // "workflow/service/<serviceName></path>".
            id: `workflow/service/${args.serviceName}${args.endpoint.path}`,
            group: "service",
            // The endpoint's own presentation wins (services declare
            // label/description/icon via the SDK's node API); the derived
            // strings stay the fallback for raw hand-written endpoints.
            label: args.endpoint.label ?? `${args.serviceName}: ${args.endpoint.path}`,
            description: args.endpoint.description
                ?? `Service node provided by "${args.serviceName}" at ${args.host}:${args.port}`,
            icon: args.endpoint.icon ?? "cloud",
        };
        this.configurationSchema = args.endpoint.configuration;
        this.inputSchema = args.endpoint.inputs;
        this.outputSchema = args.endpoint.outputs;
    }

    public async execute({ jobId, node, config, inputs, resuming, resumePayload, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        if (resuming && resumePayload !== undefined) {
            // Async completion: the service called the resume endpoint with
            // the correlation token; its payload becomes the node's outputs.
            return { outputs: resumePayload };
        }
        // resuming with resumePayload === undefined = payload-less wake
        // (JobStore.wake, admin): the service never delivered outputs — fall
        // through and re-issue the call. Safe: the idempotencyKey and the
        // callback token are stable across re-runs, so the service
        // deduplicates side effects and its callback still matches the
        // re-persisted suspend. A legitimate empty resume arrives as {}.

        // Stable over re-runs after a reclaim (same job, same node) — the
        // service deduplicates side effects (print once, mail once) with it.
        const idempotencyKey = `${jobId}:${node.id}`;
        // Deterministic per (jobId, nodeId) but unguessable without the
        // server secret: a re-execution after a reclaim (crash before the
        // suspend was persisted) reissues the SAME token, so a deduplicating
        // async service's callback with the originally delivered token still
        // matches the persisted wait state. Safe because each node id
        // suspends at most once per job (done nodes never re-execute and the
        // wait state is consumed atomically on resume).
        const token = createHmac("sha256", Configs.getServerConfigs().jwtSecret)
            .update(`workflow-callback:${jobId}:${node.id}`)
            .digest("hex");
        const url = `http://${this._host}:${this._port}${this._endpoint.path}`;
        const body: IServiceNodeRequest = {
            jobId,
            nodeId: node.id,
            idempotencyKey,
            config,
            inputs,
            callback: { jobId, token },
        };

        let response;
        try {
            response = await Axios.post<IServiceNodeResponse>(url, body, {
                // axios treats 0 as "no timeout" — non-positive declared
                // timeouts fall back to the default instead of hanging a
                // runner slot forever.
                timeout: this._endpoint.timeout && this._endpoint.timeout > 0
                    ? this._endpoint.timeout
                    : DEFAULT_TIMEOUT_MS,
            });
        } catch (e) {
            // HTTP error or timeout → the node fails with a clear message.
            if (Axios.isAxiosError(e)) {
                const status = e.response?.status;
                throw new Error(status !== undefined
                    ? `Service node request to ${url} failed with HTTP ${status}`
                    : `Service node request to ${url} failed: ${e.message}`);
            }
            throw e;
        }

        if (response.status === 202 || (isPlainObject(response.data) && response.data.async === true)) {
            // The service works asynchronously: park the job; the token gates
            // the later resume call (POST /api/workflows/jobs/:jobId/resume).
            // A callback that arrives before the park is persisted is
            // buffered by JobStore.resume and applied by JobStore.suspend.
            log("info", `Service accepted async execution (idempotencyKey ${idempotencyKey})`);
            return { suspend: { reason: "callback", token } };
        }

        // Validate the wire shape: a non-JSON body (axios leaves it a string)
        // or a non-object `outputs` would corrupt the persisted job context —
        // fail the node loudly instead.
        if (response.data !== undefined && response.data !== null && !isPlainObject(response.data)) {
            throw new Error(`Service node response from ${url} is not a JSON object`);
        }
        const outputs = response.data?.outputs ?? {};
        if (!isPlainObject(outputs)) {
            throw new Error(`Service node response from ${url} has a non-object "outputs" field`);
        }
        return { outputs };
    }
}
