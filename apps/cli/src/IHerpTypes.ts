export interface IField {
    _hid: string;
    type: string;
    fieldType: string;
    defaultValue?: unknown;
    name: string;
    optional?: boolean;
    items?: IField;
    fields?: ISchema;
    reference?: {
        type: string;
    }
    options?: {
        min?: number;
        max?: number;
    }
}

export interface ISchema {
    [key: string]: IField;
}

export interface IValues {
    [key: string]: unknown;
}