import type { GridSizes, ILayout, ILayoutColumn, ILayoutComponentFieldset, ILayoutComponentTabs, ILayoutRegion, ISchema  } from 'herp-types';
import React, { useCallback, useEffect } from 'react';
import { createContainer} from 'react-tracked';
import {produce} from "immer";
import * as _ from "lodash";
import { getNewColumn, getNewRow } from './LayoutDataGenerator';
import { camelCase } from 'lodash';
import { untrackDeep } from '../../../../utils/helper';

export interface ILayoutDesignerElements {
    region: string;
    id: string;
    component: React.ReactNode;
}

// Listener functions
export type OnPlace = (obj: {region: string; item: unknown}) => void;
export type OnRegionChange = (region: {current: ILayoutRegion; before?: ILayoutRegion;}, modification: "updated" | "deleted" | "created") => void;
export type OnReorder = (dragId: string, targetId: string, position: "before" | "after") => void;

interface ILayoutDesignerState {
    layout: ILayout;
    regionIndex: number;
    elements: ILayoutDesignerElements[];
    onPlace: OnPlace;
    onRegionChange?: OnRegionChange;
    onReorder?: OnReorder;
    disableDrag?: boolean;
    hideLayoutControls?: boolean;
    schema: ISchema;
    changed?: boolean;
}

export type LayoutPath = Array<string>;

export interface ILayoutComponentSetting {
    region?: ILayoutRegion;
    rows?: boolean;
    fieldset?: ILayoutComponentFieldset;
    tabs?: ILayoutComponentTabs;
}

// Some context actions not needed for collaboration
export type LayoutDesignerActions = {
    type: "ADD_ROW";
    path: LayoutPath;
    afterIndex: number;
} | {
    type: "ADD_COLUMN";
    path: LayoutPath;
    index: number;
    position: "before" | "after";
} | {
    type: "DELETE_COLUMN";
    path: LayoutPath;
    index: number;
} | {
    type: "CHANGE_COLUMN_COMPONENT";
    path: LayoutPath;
    component: ILayoutComponentSetting;
} | {
    type: "SET_ELEMENTS";
    elements: ILayoutDesignerState["elements"];
} | {
    type: "RESIZE_COLUMN";
    path: LayoutPath;
    index: number;
    direction: "left" | "right";
} | {
    type: "SET_CONFIG";
    disableDrag?: boolean;
    hideLayoutControls?: boolean;
};

// Moves columns in their sizes to fill or gain space partitioned to each column
const moveSpaceInColumns = (columns: ILayoutColumn[], size: GridSizes, operation: "gain" | "fill") => {
    const length = columns.length;
    let spacesToMoveArray = Array(length).fill(0); // this helper array stores the values to move for each index in columns
    
    // this function handles the rest of the division to set each size to the helper array.
    // eg. gain 6 space on 4 elements => reduce each element by 1 and two of the columns by another 1 to get the given 6.
    const calculateSpace = (s: number) => {
        const spacePerItem = Math.floor(s / length);
        const rest = s % length;
    
        if (spacePerItem >= 1) {
            for (let i = 0; i < spacesToMoveArray.length; i++) {
                spacesToMoveArray[i] += spacePerItem;
            }
    
            if (rest > 0) {
                calculateSpace(rest);
            }
        }
    
        if (spacePerItem < 1) {
            for (let i = 0; i < rest; i++) {
                spacesToMoveArray[i] += 1;
            }
        }
    }

    calculateSpace(size);

    // Apply spacesToMoveArray to columns
    let columnsBySize = operation === "gain" // order elements by size
        ? columns.map((col, i) => ({col, i})).sort((a, b) => ((b.col.size ? b.col.size : 12) - (a.col.size ? a.col.size : 12))) // gain: sort from biggest to smallest to remove more space from the bigger ones
        : columns.map((col, i) => ({col, i})).sort((a, b) => ((a.col.size ? a.col.size : 12) - (b.col.size ? b.col.size : 12))); // fill: sort from the smallest to the biggest to add space to the smaller ones
    for (let i = 0; i < columnsBySize.length; i++) {
        let col = columns[columnsBySize[i].i];
        if (col.size && operation === "gain") {
            col.size -= spacesToMoveArray[i];
        }
        if (col.size && operation === "fill") {
            col.size += spacesToMoveArray[i];
        }
    }

    return columns;
}



// helper function to get the number of existing regions
const regionFinder = (rows: ILayout['rows'], index: number = 0) => {
    for (const row of rows) {
        for (const col of row.columns) {
            if (col.content.region) {
                index++;
            }

            if (col.content.rows) {
                index += regionFinder(col.content.rows, index);
            }
        }
    }

    return index;
}


const reducer = (state: ILayoutDesignerState , action: LayoutDesignerActions) => {
    const newState = produce<ILayoutDesignerState>(state, draftState => {
        draftState.changed = true;
        
        switch (action.type) {
            case "SET_ELEMENTS":
                console.log("Reset elements in layout context");
                draftState.elements = action.elements;
                break;
            case "SET_CONFIG":
                draftState.disableDrag = action.disableDrag;
                draftState.hideLayoutControls = action.hideLayoutControls;
                break;
            case "ADD_ROW":
                let rows = [..._.get(draftState.layout, action.path)];

                const newColumn = getNewColumn(12, "region" + ++draftState.regionIndex);
                rows.splice(action.afterIndex + 1, 0, getNewRow([newColumn]));
                // Trigger event listener
                if (state.onRegionChange && newColumn.content.region) state.onRegionChange({current: newColumn.content.region}, "created");

                _.set(draftState.layout, action.path, rows);
                break;
            case "CHANGE_COLUMN_COMPONENT":
                let columnComponent = _.get(draftState.layout, action.path) as ILayoutColumn;

                // change to region
                if (action.component.region) {
                    delete columnComponent.content.rows;
                    delete columnComponent.component;
                    columnComponent.content.region = {
                        ...action.component.region,
                        name: action.component.region.name === null ? "region" + ++draftState.regionIndex : camelCase(action.component.region.name),
                    };
                }

                // change to rows
                if (action.component.rows) {
                    delete columnComponent.component;

                    const newColumn = getNewColumn(12, columnComponent.content.region ? camelCase(columnComponent.content.region.name) : "region" + ++draftState.regionIndex);
                    // Trigger event listener
                    if (state.onRegionChange && newColumn.content.region) state.onRegionChange({current: newColumn.content.region, before: columnComponent.content.region}, "updated");
                    columnComponent.content.rows = [getNewRow([newColumn])];
                    columnComponent.content.rows[0].columns[0].content.region = columnComponent.content.region;
                    delete columnComponent.content.region;
                }

                // change to fieldset
                if (action.component.fieldset) {
                    delete columnComponent.component;
                    // add component fieldset
                    columnComponent.component = {
                        fieldset: {
                            ...action.component.fieldset,
                            _hid: new Date().toISOString(),
                        }
                    };

                    // switch to rows in general
                    if (!columnComponent.content.rows) {
                        const newColumn = getNewColumn(12, columnComponent.content.region ? camelCase(columnComponent.content.region.name) : "region" + ++draftState.regionIndex);
                        // Trigger event listener
                    if (state.onRegionChange && newColumn.content.region) state.onRegionChange({current: newColumn.content.region, before: columnComponent.content.region}, "updated");
                        columnComponent.content.rows = [getNewRow([newColumn])];
                        delete columnComponent.content.region;
                    }
                }

                // change to tabs
                if (action.component.tabs) {
                    delete columnComponent.component;

                    // switch to rows in general
                    if (!columnComponent.content.rows) {
                        const newColumn = getNewColumn(12, columnComponent.content.region ? columnComponent.content.region.name : "region" + ++draftState.regionIndex);
                        // Trigger event listener
                        if (state.onRegionChange && newColumn.content.region) state.onRegionChange({current: newColumn.content.region, before: columnComponent.content.region}, "updated");
                        columnComponent.content.rows = [getNewRow([newColumn])];
                        delete columnComponent.content.region;
                    }

                    columnComponent.content.rows[0].component = {
                        tabs: action.component.tabs,
                    };

                    // create columns based on tabs
                    const tabItems = action.component.tabs.tabItems
                    let columns: ILayoutColumn[] = []
                    for (let i = 0; i < tabItems.length; i++) {
                        if (columnComponent.content.rows[0].columns[i]) {
                            columns.push(columnComponent.content.rows[0].columns[i]);
                            continue;
                        }
                        const newColumn = getNewColumn(12, tabItems[i]);
                        if (state.onRegionChange && newColumn.content.region) state.onRegionChange({current: newColumn.content.region}, "created");
                        columns.push(newColumn);
                    }
                    columnComponent.content.rows[0].columns = columns;
                }
                _.set(draftState, action.path, columnComponent);
                
                break;
            case "DELETE_COLUMN":
                let deleteColumns = [..._.get(draftState.layout, action.path) as ILayoutColumn[]];
                const sizeToGrow = deleteColumns[action.index].size;
                const deletedColumn = deleteColumns.splice(action.index, 1);
                if (state.onRegionChange && deletedColumn[0].content.region) state.onRegionChange({current: deletedColumn[0].content.region}, "deleted");

                // Last element also deletes the parent rows
                if (deleteColumns.length === 0) {
                    const rowIndex = action.path[action.path.length - 2];
                    const rowPath = action.path.slice(0, action.path.length - 2);
                    let rows = [..._.get(draftState.layout, rowPath)];
                    rows.splice(Number(rowIndex), 1);
                    _.set(draftState.layout, rowPath, rows);
                    break;
                }

                if (sizeToGrow) {
                    deleteColumns = moveSpaceInColumns(deleteColumns, sizeToGrow, "fill");
                }

                
                _.set(draftState.layout, action.path, deleteColumns);
                break;
            case "ADD_COLUMN":
                let columns = [..._.get(draftState.layout, action.path) as ILayoutColumn[]];

                if (columns.length === 12) {
                    break;
                }

                // recalculate the sizes of the existing columns to make space for the new added column
                let sizeToSet: ILayoutColumn["size"] = 12;
                let actualSize: number = 0;
                for (const col of columns) {
                    actualSize += col.size ? col.size : 12;
                }

                if (actualSize <= 12 && columns.length > 0) {
                    const newSize = Math.floor(12 / (columns.length + 1)); // Size of new column based on already existing columns
                    columns = moveSpaceInColumns(columns, newSize as GridSizes, "gain");
                    sizeToSet = newSize as ILayoutColumn["size"];
                }

                const indexPosition = action.position === "after" ? 1 : 0;
                const createdColumn = getNewColumn(sizeToSet, "region" + ++draftState.regionIndex);
                if (state.onRegionChange && createdColumn.content.region) state.onRegionChange({current: createdColumn.content.region}, "created");
                columns.splice(action.index + indexPosition, 0, createdColumn);

                _.set(draftState.layout, action.path, columns);
                break;

            case "RESIZE_COLUMN":
                const index = action.index;
                const neighbor = action.direction === "left" ? action.index -1 : action.index + 1;
                let columnsToResize = [..._.get(draftState.layout, action.path) as ILayoutColumn[]];

                if (neighbor < 0 || neighbor >= columnsToResize.length) {
                    break;
                }
                
                let colGrow = columnsToResize[index];
                let colShrink = columnsToResize[neighbor];
                if (colGrow.size && colShrink.size && colShrink.size - 1 > 0) {
                    colGrow.size += 1;
                    colShrink.size -= 1;
                }

                break;
        }
    });
    
    return newState;
};


const {
    Provider: LayoutDesignerProvider,
    useTrackedState: useLayoutDesignerState,
    useUpdate: useDispatch,
} = createContainer<ILayoutDesignerState, (action: LayoutDesignerActions) => any, {
    layout: ILayoutDesignerState["layout"];
    elements?: ILayoutDesignerElements[];
    schema: ISchema;
    onPlace?: OnPlace;
    onRegionChange?: OnRegionChange;
    onReorder?: OnReorder;
    disableDrag?: boolean;
    hideLayoutControls?: boolean;
}>((props) => {
    const { layout, onPlace, schema, onReorder, disableDrag, hideLayoutControls } = props;
    const elements = props.elements;
    const initialState: ILayoutDesignerState = {
        layout,
        regionIndex: regionFinder(layout.rows),
        elements: elements ? elements : [],
        schema,
        onPlace: onPlace ? onPlace : () => {},
        onReorder,
        disableDrag,
        hideLayoutControls,
        changed: false,
    }

    const [state, dispatch] = React.useReducer(reducer, initialState);

    useEffect(() => {
        if (elements) {
            dispatch({type: "SET_ELEMENTS", elements});
        }
    }, [elements]);

    useEffect(() => {
        dispatch({type: "SET_CONFIG", disableDrag, hideLayoutControls});
    }, [disableDrag, hideLayoutControls]);

    return [state, dispatch];
});

const useLayoutDesignerDispatch = () => {
    const dispatch = useDispatch();
    return useCallback((action: LayoutDesignerActions) => {
      const untrackedAction = untrackDeep(action);
      dispatch(untrackedAction);
    }, [dispatch]);
  };

  export {
    LayoutDesignerProvider,
    useLayoutDesignerState,
    useLayoutDesignerDispatch,
    reducer as layoutDesignerReducer,
    moveSpaceInColumns,
    regionFinder,
}