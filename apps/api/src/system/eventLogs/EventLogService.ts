import _ from 'lodash';
import type EventLog from './EventLog.js';
import type { IEventLog } from './EventLog.js';
import SchemaService from '../schemas/SchemaService.js';

type ListenerCallback = (event: EventLog) => void;
type EventLogListener = {
    callback: ListenerCallback;
    source: string[];
    actions?: string[];
}

/**
 * Service singleton to work with entities
 *
 * @class EventService
 */
class EventLogService {
    private static instance: EventLogService;

    private _logs: Array<EventLog> = [];
    private _logsLimit: number = 100;
    private _listener: Array<EventLogListener> = [];
    
    public static getInstance(): EventLogService {
        if (!EventLogService.instance) {
            EventLogService.instance = new EventLogService();
        }

        return EventLogService.instance;
    }

    private _logHistory() {
        if (this._logs.length > this._logsLimit) this._logs.length = this._logsLimit;
    }


    private _isSourceMatch(rule?: string[], actual?: string[]) {
        if (!rule || rule.length === 0) return true;            // leer => alle
        if (!actual || actual.length < rule.length) return false;
        // rule muss Prefix von actual sein
        for (let i = 0; i < rule.length; i++) {
        if (actual[i] !== rule[i]) return false;
        }
        return true;
    }

    private _isActionMatch(rule?: string[], actual?: string) {
        if (!rule || rule.length === 0) return true;            // leer => alle
        return rule.includes(actual);
    }

    public emit(eventLog: Omit<IEventLog, "createdAt" | "type" >) {
        const schema = SchemaService.getInstance().getSchema("eventLog");
        const log = {
            ...eventLog,
            createdAt: new Date(),
            type: "eventLog",
        } as IEventLog;
        const newLog = schema.build(log);

        this._logs.push(newLog);
        this._logHistory();

        // Fire Listener Callbacks
        for (const l of this._listener) {
            if (this._isSourceMatch(l.source, newLog.source) && this._isActionMatch(l.actions, newLog.action)) {
                try {
                    l.callback(newLog);
                } catch (err) {
                    console.error('EventLogService listener error:', err);
                }
            }
        }
    }



    public on(source: string[], cb: ListenerCallback);
    public on(source: string[], actions: string[], cb: ListenerCallback)
    public on(
        arg1?: string[],
        arg2?: ListenerCallback | string[],
        arg3?: ListenerCallback
    ) {
        let cb: ListenerCallback;
        let actions: string[];
        let source: string[];

        if (Array.isArray(arg1) && typeof arg2 === 'function') {
            source = arg1;
            cb = arg2 as ListenerCallback;
        } else if (Array.isArray(arg1) && typeof Array.isArray(arg2) && typeof arg3 === 'function') {
            source = arg1;
            actions = arg2 as string[];
            cb = arg3;
        } else {
        throw new Error('Invalid arguments for EventLogService.on');
        }

        // Dedupe
        const existingIdx = this._listener.findIndex(l => l.callback === cb);

        if (existingIdx >= 0) {
            this._listener[existingIdx] = {
                callback: cb,
                source,
                actions,
            };
        } else {
            this._listener.push({
                callback: cb,
                source,
                actions,
            });
        }
    }

    public off(cb: ListenerCallback): boolean {
        const before = this._listener.length;
        this._listener = this._listener.filter(l => l.callback !== cb);
        return this._listener.length < before;
    }

}

// Singleton export
export default EventLogService;