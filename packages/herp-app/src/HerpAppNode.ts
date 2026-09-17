import type { IAppNodeConfiguration, IAppNodeEndpoint, IAppNodeRequest, IAppNodeResponse } from "herp-types";
import { callerOf } from "herp-types/utils";
import type HerpAppInstance from "./HerpAppInstance.js";

/** The engine request as the execute handler sees it — config/inputs typed
 *  by the node author. */
export interface IAppNodeExecuteRequest<TConfig, TInputs> extends Omit<IAppNodeRequest, "config" | "inputs"> {
    config: TConfig;
    inputs: TInputs;
    /**
     * The user the job runs as (the workflow's runAs, else the one who triggered it), forwarded
     * by the core under `x-herp-caller`; nothing for a core that does not forward it. An app
     * that writes on the user's behalf names this user as the author instead of itself.
     */
    caller?: string;
}

export type AppNodeResult<TOutputs> = { outputs: TOutputs } | { async: true };

/**
 * A workflow node provided by this app — the ergonomic twin of
 * {@link HerpAppTask}: declares the endpoint contract (schemas, label,
 * icon), registers the fastify route and answers the engine protocol
 * (`IAppNodeRequest`/`IAppNodeResponse`), so node authors only write
 * the execute handler.
 *
 * Sync: the handler returns `{ outputs }` — published to the job context.
 * Async: the handler returns `this.acceptAsync()` (HTTP 202, the job parks)
 * and the app later calls `complete(request.callback, outputs)` — a
 * signed resume POST; the engine buffers early callbacks, so no retry logic
 * is needed. A thrown handler error answers 500 and fails the workflow node.
 *
 * `request.idempotencyKey` is stable across re-runs of the same node in the
 * same job (runner reclaim) — deduplicate side effects with it.
 */
export default class HerpAppNode<
    TInputs = Record<string, unknown>,
    TOutputs extends Record<string, unknown> = Record<string, unknown>,
    TConfig = Record<string, unknown>,
> {

    private _onExecute?: (request: IAppNodeExecuteRequest<TConfig, TInputs>) => Promise<AppNodeResult<TOutputs>>;

    constructor(private _configuration: IAppNodeConfiguration, private _app: HerpAppInstance) {
        this._app.fastify.post<{ Body: IAppNodeRequest, Reply: IAppNodeResponse }>(
            this.path,
            async (req, res) => {
                if (!this._onExecute) {
                    throw new Error(`App node "${this._configuration.name}" has no execute handler`);
                }
                const body = req.body;
                const result = await this._onExecute({
                    ...body,
                    config: (body.config ?? {}) as TConfig,
                    inputs: (body.inputs ?? {}) as TInputs,
                    caller: callerOf(req.headers),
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
     *  the node type id `workflow/app/<appName><path>`. */
    get path(): string {
        return this._configuration.path ?? `/nodes/${this._configuration.name}`;
    }

    /** The wire contract collected into the app registration. */
    get endpoint(): IAppNodeEndpoint {
        const { name: _name, path: _path, ...contract } = this._configuration;
        return { ...contract, path: this.path };
    }

    public onExecute(callback: (request: IAppNodeExecuteRequest<TConfig, TInputs>) => Promise<AppNodeResult<TOutputs>>): void {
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
    public async complete(callback: IAppNodeRequest["callback"], outputs: TOutputs): Promise<void> {
        await this._app.resumeWorkflowJob(callback, outputs);
    }
}
