import React, { useMemo, useRef } from 'react';
import { createContainer } from 'react-tracked';
import {produce} from "immer";
import { IQuery, IValues, IView, IViewState, ViewLocalSave } from 'herp-types';
import * as _ from "lodash";
import useContent from '../../utils/useContent';
import { getKanbanColumnFieldName, getKanbanOrderFieldName } from './kanban/ViewKanbanUtils';
import { isOfType } from '../../utils/helper';
import useSystemEvents from '../../utils/socket/useSystemEvents';

const localStorageKey = "views";

// Some context actions not needed for collaboration
export type ViewStateActions = {
    type: "SET_DATA";
    data: IViewState["data"];
} | {
    type: "SET_SETTINGS";
    settings: IViewState["settings"];
} | {
    type: "SET_DATA_ITEM";
    data: IValues;
} | {
    type: "KANBAN_SET_INDEX";
    item: IValues;
    toIndex?: number;
    column?: string;
    place?: "above" | "below"
} | {
    type: "SELECT";
    id: string;
} | {
    type: "SELECTION_CLEAR";
} | {
    type: "SET_QUERY";
    query: Partial<IViewState["query"]>;
};


const reducer = (state: IViewState , action: ViewStateActions) => {
    const saveToLocalStorage = (draftState: IViewState) => {
        // save query to local storage
        const views = JSON.parse(localStorage.getItem(localStorageKey) ? String(localStorage.getItem(localStorageKey)) : "{}") as {[keys: string] : ViewLocalSave};
        localStorage.setItem(localStorageKey, JSON.stringify({
            ...views,
            [draftState.configuration._hid.toString()]: {
                query: draftState.query,
                settings: draftState.settings,
            },
        }));
    };
    

    const newState = produce<IViewState>(state, draftState => {
        switch (action.type) {
            case "SELECT":
                // Kanban is only maxSelect 1
                if (state.configuration.viewType.kanban) {
                    _.set(draftState, "configuration.selection.maxSelect", 1);
                }

                // Others follows the configuration
                const index = draftState.selected.findIndex(item => item === action.id);
                if (index >= 0) {
                    draftState.selected.splice(index, 1);
                } else {
                    if (draftState.configuration?.selection?.maxSelect) {
                        const max = draftState.configuration.selection.maxSelect;
                        if (draftState.selected.length >= max) {
                            draftState.selected.splice(0, draftState.selected.length - max + 1); // + 1 is the slot for the new selected pushed afterwards
                        }
                    }
                    draftState.selected.push(action.id);
                }
                break;
            case "SELECTION_CLEAR":
                draftState.selected = [];
                break;
            case "SET_SETTINGS":
                draftState.settings = {
                    ...draftState.settings ? draftState.settings : {}, 
                    ...action.settings,
                };
                saveToLocalStorage(draftState);
                break;
            case "SET_DATA":
                draftState.data = action.data;

                // When kanban orderFieldName is known then resort the request to use orderField values. This is independent to the set sorting.
                const orderFieldNameKanban = getKanbanOrderFieldName(state.configuration);
                if (orderFieldNameKanban && draftState?.query?.sort && draftState.data && action.data && draftState.query.sort[orderFieldNameKanban]) {
                    draftState.data.data = [...action.data.data].sort((a, b) => Number(a[orderFieldNameKanban]) - Number(b[orderFieldNameKanban]));
                }

                draftState.dataFetching = false;
                break;
            case "SET_DATA_ITEM":
                if (!state.data || !draftState.data) {
                    return;
                }
               const indexToChange = state.data.data.findIndex(entry => entry._hid === action.data._hid);
               if (indexToChange) {
                            draftState.data.data[indexToChange] = {
                                ...draftState.data.data[indexToChange],
                                ...action.data,
                            };
                };
                draftState.dataFetching = false;
                break;
            case "KANBAN_SET_INDEX":
                if (!state.data || !draftState.data) {
                    return;
                }

                const orderFieldName = getKanbanOrderFieldName(state.configuration);
                const columnFieldName = getKanbanColumnFieldName(state.configuration);

                if (action.place && orderFieldName) {  
                    const oldIndex = Number(action.item[orderFieldName]);
                    const toIndex = action.toIndex !== undefined ? action.toIndex 
                                                    // get last index of a column when no toIndex is given
                                                    : action.column && columnFieldName && draftState.data.data.length > 0 && draftState.data.data.filter(item => item[columnFieldName] === action.column).length > 0 ? Number(draftState.data.data.filter(item => item[columnFieldName] === action.column).sort((a, b) => Number(b[orderFieldName]) - Number(a[orderFieldName]))[0][orderFieldName])
                                                    // keep index
                                                    : oldIndex;
                    const direction = oldIndex > toIndex ? 1 : -1;
                    const indexToSet = direction > 0 && action.place === "below" ? toIndex + 1
                                                    : direction < 0 && action.place === "above" ? toIndex - 1
                                                    : toIndex;
                    const upperIndex = Math.max(oldIndex ? oldIndex : draftState.data.data.length, indexToSet);
                    const lowerIndex = Math.min(oldIndex ? oldIndex : draftState.data.data.length, indexToSet);

                    for (const dataItem of draftState.data.data) {
                        if (oldIndex === indexToSet) {
                            continue;
                        }

                        const currentItemIndex = Number(dataItem[orderFieldName]);

                        // Move all cards in between
                        if (currentItemIndex >= lowerIndex && currentItemIndex <= upperIndex) {
                            dataItem[orderFieldName] = Number(dataItem[orderFieldName]) + direction;
                        }

                        if (dataItem._hid === action.item._hid) {
                            dataItem[orderFieldName] = indexToSet;
                        }
                    }

                }

                for (const dataItem of draftState.data.data) {
                    if (action.column && columnFieldName && dataItem._hid === action.item._hid) {
                        dataItem[columnFieldName] = action.column;
                    }
                }
                // Sort the new indexes when query has the orderFieldName as sort criteria
                if (orderFieldName && draftState?.query?.sort && draftState.query.sort[orderFieldName] ) {
                    draftState.data.data.sort((a, b) => Number(a[orderFieldName]) - Number(b[orderFieldName]));
                }

                draftState.dataFetching = false;
                break;
            case "SET_QUERY":
                let newQuery: IViewState["query"] = {
                    ...state.query,
                    ...action.query,
                };

                // remove filter when key exists but is undefined
                if (action.query.hasOwnProperty("filter") && action.query.filter === undefined) delete newQuery.filter;

                if (!_.isEqual(state.query, newQuery)) {
                    draftState.dataFetching = true;
                    draftState.query = newQuery;
                    state.refetch(newQuery);
                }

                saveToLocalStorage(draftState);
                break;
        }
    });

    return newState;
};


export const {
    Provider: ViewProvider,
    useTrackedState: useViewState,
    useUpdate: useViewDispatch,
} = createContainer<IViewState, (action: ViewStateActions) => any, { 
    data?: IViewState["data"];
    query?: Partial<IViewState["query"]>;
    configuration: IView;
    selected?: IViewState["selected"];
    requestPath?: string;
}>((props) => {
    const { configuration, selected, requestPath } = props;
    const loadedIds = useRef<Array<string>>([]);
    const loadedViewData: ViewLocalSave = useMemo(() => {
        const views = JSON.parse(localStorage.getItem(localStorageKey) ? String(localStorage.getItem(localStorageKey)) : "{}") as {[keys: string] : IQuery | ViewLocalSave};
        const resolved = views[configuration._hid.toString()] ? views[configuration._hid.toString()] : {};
        if (!isOfType<ViewLocalSave>(resolved, "query")) {
            return {query: resolved};
        }
        return resolved;
    }, [configuration._hid]);

    // Generate default Queries depending on viewType
    let defaultQueryByViewType: IQuery = {};
    const indexFieldName = getKanbanOrderFieldName(configuration);
    if (indexFieldName) {
        defaultQueryByViewType.sort = {[indexFieldName]: -1};
    }

    // generate settings depending on viewType
    let settings: IViewState["settings"] = {};
    if (configuration.viewType.kanban) {
        settings = {type: "kanbanSettings", scrollColumnsSeparately: true};
    }
    if (configuration.viewType.table) {
        settings = {type: "tableSettings"};
    }


    // Bringing all presets together
    const query = useRef<IQuery>({
        ...{
            skip: 0,
            limit: 50,
            // populateLevel: 1,
            populate: ["customer.existingCustomer"],
        },
        ...defaultQueryByViewType,
        ...(props.query ? props.query : {}),
        ...loadedViewData.query,
    });

    const {data, isLoading, refetch} = useContent(
        requestPath ? "/" + requestPath : undefined, 
        query.current,
        {
            onSuccess: (data) => {
                dispatch({type: "SET_DATA", data: data});
                loadedIds.current = data.data.map(item => item._hid.toString());
            },
        }
    );

    // Fetch data on update Event
    useSystemEvents("content:update", (updateEvent) => {
        if (loadedIds.current?.indexOf(updateEvent.id) >= 0) {
            refetch();
        }
    });

    const state: IViewState = {
        data: props.data ? props.data : data ? data : {data: [], length: 0},
        configuration,
        dataFetching: isLoading,
        query: query.current,
        selected: selected ? selected :  [],
        settings: {
            ...settings,
            ...loadedViewData.settings ? loadedViewData.settings : {},
        },
        refetch: (q: IQuery) => {
            query.current = q;
            refetch();
        },
    }
    const [liveState, dispatch] = React.useReducer(reducer, state);

    return [liveState, dispatch];
});