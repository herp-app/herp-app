import { IListSort, IQuery, IValues } from "../../app/IApp";
import { IDisplay } from "../displays/IDisplay";
import { IField } from "../fields/IFields";
import { ISchema } from "../fields/ISchema";
import { IFieldEnumeration } from "../fields/types/IFieldEnumeration";
import { IFieldNumber } from "../fields/types/IFieldNumber";
import { IEntity, IFormResponse } from "../forms/IForm";
import IMenu from "../menus/IMenu";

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
    editForm?: IFormResponse;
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
    filterSchema?: ISchema;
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