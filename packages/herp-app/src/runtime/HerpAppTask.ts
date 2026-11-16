import type { IAppTaskResponse, IAppTask } from "herp-types";
import type HerpAppInstance from "./HerpAppInstance.js";

/**
 * @file One task of an app, like "restart".
 * It registers the routes the core calls to start the task, ask its status,
 * finish it or abort it. The app author sets a handler for each step.
 */


export default class HerpAppTask<Start, Status = Start, Done = Start, Abort = Start> {

    private _onStart?: () => Promise<IAppTaskResponse<Start>>;
    private _onStatus?: () => Promise<IAppTaskResponse<Status>>;
    private _onDone?: () => Promise<IAppTaskResponse<Done>>;
    private _onAbort?: () => Promise<IAppTaskResponse<Abort>>;


    get configuration(): IAppTask {
        return this._configuration;
    }

    constructor(private _configuration: IAppTask, private _app: HerpAppInstance) {

        this._app.fastify.post<{
            Reply: {
                201: IAppTaskResponse<Start>;
                202: IAppTaskResponse<Start>;
            }
        }>(this._configuration.path, async (req, res) => {
            
            if (this._onStart) {
                const status = await this._onStart();
                if (status.done) {
                    res.code(201).send(status); // 201 job done with response
                    return;
                }
                res.code(202).send(status); // 202 job runs longer then response
            }
        });

        this._app.fastify.get<{
            Reply: {
                200: IAppTaskResponse<Status | Done>
            }
        }>(this._configuration.path, async (req, res) => {
            if (this._onStatus) {
                const status = await this._onStatus();

                if (status.done && this._onDone) {
                    const doneStatus = await this._onDone();
                    res.code(200).send(doneStatus);
                    return;
                }

                res.code(200).send(status);
                return;
            }

            // "Instant" tasks (only onStart, no onStatus — e.g. restart,
            // clear-cache) have no ongoing status to report. A status
            // poll on such a task is normal (the UI checks every task on
            // open), so answer "nothing running" instead of throwing a
            // 500 the caller would surface as an error.
            res.code(200).send({ done: true } as IAppTaskResponse<Status | Done>);
        });

        this._app.fastify.delete<{
            Reply: {
                200: IAppTaskResponse<Abort>
            }
        }>(this._configuration.path, async (req, res) => {
            if (this._onAbort) {
                const status = await this._onAbort();
                res.code(200).send(status);
                return;
            }

            throw Error("No abort mechanic available");
        });

    }

    public onStart(callback: () => Promise<IAppTaskResponse<Start>>) {
        this._onStart = callback;
    }

    public onStatus(callback: () => Promise<IAppTaskResponse<Status>>) {
        this._onStatus = callback;
    }

    public onDone(callback: () => Promise<IAppTaskResponse<Done>>) {
        this._onDone = callback;
    }

    public onAbort(callback: () => Promise<IAppTaskResponse<Abort>>) {
        this._onAbort = callback;
    }
}