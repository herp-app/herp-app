import type { IDisplay } from "./IDisplay.js";
import type { IEntity } from "./IEntity.js";
import type { IField } from "./IFields.js";
import type { IFilter, IQuery } from "./IFilter.js";
import type { IForm } from "./IForm.js";
import type { IMenu } from "./IMenu.js";
import type { IFieldEnumeration } from "./fields/IFieldEnumeration.js";
import type { IFieldNumber } from "./fields/IFieldNumber.js";
import type { IValues } from "./general.js";

export interface IViewTable {
    columns: Array<{
        field: IField;
        sortable?: boolean;
    }>;
    rowActions?: Array<IMenu>;
}

export interface IViewTableSettings {
    type: "tableSettings";
}

export interface IViewKanban {
    columns: IFieldEnumeration;
    weight: IFieldNumber;
    cardDisplay: IDisplay;
    itemActions?: Array<IMenu>;
    editForm?: IForm;
}

export interface IViewKanbanSettings {
    type: "kanbanSettings";
    scrollColumnsSeparately: boolean;
}


export interface IView extends IValues {
    type: "view";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    viewType: {
        table?: IViewTable;
        kanban?: IViewKanban;
    };
    entity: IEntity;
    actions?: Array<IMenu>;
    selection?: {
        maxSelect?: number;
    };
    filterSchema?: IFilter;
}

export interface IViewSettings {
    
}

export interface IViewType<T extends keyof IView["viewType"]> extends IView {
    viewType: T extends "table" ? {
        table: IViewTable;
    }
    : T extends "kanban" ? {
        kanban: IViewKanban;
    }
    : {};
}

export type ViewSettings = IViewKanbanSettings | IViewTableSettings | {};

export type ViewLocalSave = {query: IQuery, settings?: ViewSettings};

export interface IViewState {
    data?: {
        data: Array<IValues>;
        length: number;
    };
    dataFetching: boolean;
    configuration: IView;
    settings:  ViewSettings;
    query: IQuery;
    selected: Array<string>;
    refetch: (query: IQuery) => void;
}

export interface IViewProps {
    onSelect?: (id: Array<string>) => void;
    maxSelect?: number;
    disableActions?: boolean;
}