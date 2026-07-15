import type { IClientCommand } from "./types.js";

/**
 * In-memory queue of control commands (run-now / cancel) the service hands to
 * clients when they poll `GET /backup/clients/me/commands`. Intentionally not
 * persisted: commands are transient intents that only make sense while both
 * sides are connected; on restart the client simply re-polls and nothing is
 * owed. Keyed by client hid.
 */
export default class CommandQueue {
    private _queues = new Map<string, IClientCommand[]>();

    public push(clientHid: string, command: IClientCommand): void {
        const queue = this._queues.get(clientHid) ?? [];
        queue.push(command);
        this._queues.set(clientHid, queue);
    }

    /** Drains and returns all pending commands for a client. */
    public drain(clientHid: string): IClientCommand[] {
        const queue = this._queues.get(clientHid) ?? [];
        this._queues.delete(clientHid);
        return queue;
    }
}
