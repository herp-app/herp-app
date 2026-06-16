export interface IIndex {
    name: string;
    value: number;
    /**
     * Optional cron expression. When set, the index value is reset to 0 on this
     * schedule by the IndexService — e.g. "0 0 * * 1" restarts the counter every
     * Monday 00:00 so serials embedding the calendar week count from 1 again.
     */
    reset?: string;
}

export interface IIndexStore { [key: string]: IIndex; }