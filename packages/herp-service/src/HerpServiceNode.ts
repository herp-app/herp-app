import type { IServiceNodeConfiguration, IServiceNodeEndpoint, IServiceNodeRequest, IServiceNodeResponse } from "herp-types";
import type HerpServiceInstance from "./HerpServiceInstance.js";

/** The engine request as the execute handler sees it — config/inputs typed
 *  by the node author. */
export interface IServiceNodeExecuteRequest<TConfig, TInputs> extends Omit<IServiceNodeRequest, "config" | "inputs"> {
    config: TConfig;
    inputs: TInputs;
}

export type ServiceNodeResult<TOutputs> = { outputs: TOutputs } | { async: true };

/**
 * A workflow node provided by this service — the ergonomic twin of
 * {@link HerpServiceTask}: declares the endpoint contract (schemas, label,
 * icon), registers the fastify route and answers the engine protocol
 * (`IServiceNodeRequest`/`IServiceNodeResponse`), so node authors only write
 * the execute handler.
 *
 * Sync: the handler returns `{ outputs }` — published to the job context.
 * Async: the handler returns `this.acceptAsync()` (HTTP 202, the job parks)
 * and the service later calls `complete(request.callback, outputs)` — a
 * signed resume POST; the engine buffers early callbacks, so no retry logic
 * is needed. A thrown handler error answers 500 and fails the workflow node.
 *
 * `request.idempotencyKey` is stable across re-runs of the same node in the
 * same job (runner reclaim) — deduplicate side effects with it.
 */
export default class HerpServiceNode<
    TInputs = Record<string, unknown>,
    TOutputs extends Record<string, unknown> = Record<string, unknown>,
    TConfig = Record<string, unknown>,
> {

    private _onExecute?: (request: IServiceNodeExecuteRequest<TConfig, TInputs>) => Promise<ServiceNodeResult<TOutputs>>;

    constructor(private _configuration: IServiceNodeConfiguration, private _service: HerpServiceInstance) {
        this._service.fastify.post<{ Body: IServiceNodeRequest, Reply: IServiceNodeResponse }>(
            this.path,
            async (req, res) => {
                if (!this._onExecute) {
                    throw new Error(`Service node "${this._configuration.name}" has no execute handler`);
                }
                const body = req.body;
                const result = await this._onExecute({
                    ...body,
                    config: (body.config ?? {}) as TConfig,
                    inputs: (body.inputs ?? {}) as TInputs,
                });
                if ("async" in result && result.async) {
                    res.code(202).send({ async: true });
                    return;
                }
                res.code(200).send({ outputs: (result as { outputs: TOutputs }).outputs });
            },
        );
    }

    /** The registered route (defaults to `/nodes/<name>`); also the tail of
     *  the node type id `workflow/service/<serviceName><path>`. */
    get path(): string {
        return this._configuration.path ?? `/nodes/${this._configuration.name}`;
    }

    /** The wire contract collected into the service registration. */
    get endpoint(): IServiceNodeEndpoint {
        const { name: _name, path: _path, ...contract } = this._configuration;
        return { ...contract, path: this.path };
    }

    public onExecute(callback: (request: IServiceNodeExecuteRequest<TConfig, TInputs>) => Promise<ServiceNodeResult<TOutputs>>): void {
        this._onExecute = callback;
    }

    /** Handler return value for async execution: answers 202, the job parks
     *  until {@link complete} delivers the outputs. */
    public acceptAsync(): { async: true } {
        return { async: true };
    }

    /** Complete an async execution: wakes the parked job with the outputs
     *  through the signed resume callback. Safe to call before the job is
     *  parked (the engine buffers early resumes) — never retry. */
    public async complete(callback: IServiceNodeRequest["callback"], outputs: TOutputs): Promise<void> {
        await this._service.resumeWorkflowJob(callback, outputs);
    }
}
