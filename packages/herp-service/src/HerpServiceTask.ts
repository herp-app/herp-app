import type { IMicroserviceTaskResponse, IServiceTask } from "herp-types";
import { HerpServiceInstance } from "./HerpService.js";


export default class HerpServiceTask<Start, Status = Start, Done = Start, Abort = Start> {

    private _onStart?: () => Promise<IMicroserviceTaskResponse<Start>>;
    private _onStatus?: () => Promise<IMicroserviceTaskResponse<Status>>;
    private _onDone?: () => Promise<IMicroserviceTaskResponse<Done>>;
    private _onAbort?: () => Promise<IMicroserviceTaskResponse<Abort>>;


    get configuration(): IServiceTask {
        return this._configuration;
    }

    constructor(private _configuration: IServiceTask, private _service: HerpServiceInstance) {

        this._service.fastify.post<{
            Reply: {
                201: IMicroserviceTaskResponse<Start>;
                202: IMicroserviceTaskResponse<Start>;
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

        this._service.fastify.get<{
            Reply: {
                200: IMicroserviceTaskResponse<Status | Done>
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
            res.code(200).send({ done: true } as IMicroserviceTaskResponse<Status | Done>);
        });

        this._service.fastify.delete<{
            Reply: {
                200: IMicroserviceTaskResponse<Abort>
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

    public onStart(callback: () => Promise<IMicroserviceTaskResponse<Start>>) {
        this._onStart = callback;
    }

    public onStatus(callback: () => Promise<IMicroserviceTaskResponse<Status>>) {
        this._onStatus = callback;
    }

    public onDone(callback: () => Promise<IMicroserviceTaskResponse<Done>>) {
        this._onDone = callback;
    }

    public onAbort(callback: () => Promise<IMicroserviceTaskResponse<Abort>>) {
        this._onAbort = callback;
    }
}