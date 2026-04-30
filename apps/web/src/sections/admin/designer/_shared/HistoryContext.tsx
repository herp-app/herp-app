/**
 * Public re-export of the history primitive for designer composition.
 *
 * Convention: history context is provided externally; if a designer is mounted
 * standalone without an outer HistoryContext, it creates a local one. Multiple
 * designers under one history share an undo stack — Cmd-Z reverts the last
 * user action regardless of which panel produced it.
 */

export { createHistoryAtomStore } from '../../../../utils/jotai/createHistoryAtomStore';
export { buildHistoryReducer, createInitialHistoryState, MAX_HISTORY } from '../../../../utils/jotai/historyReducer';
export type {
    IHistoryState,
    HistoryCoalesceConfig,
    HistoryReducerConfig,
} from '../../../../utils/jotai/historyReducer';
