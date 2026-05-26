import type FileAdapter from '../../../adapters/FileAdapter.js';

export interface ConfigOperationContext {
    configurationsPath: string;
    fileAdapter: FileAdapter;
}

export interface EntityConfig {
    _hid: string;
    type: 'entity';
    bundle: string;
    name: string;
    label: string;
    description?: string;
    fields: Record<string, string>;
}

export interface FieldConfig {
    _hid: string;
    type: 'field';
    fieldType: string;
    bundle: string;
    name: string;
    label: string;
    optional?: boolean;
    defaultValue?: unknown;
    [key: string]: unknown;
}

export interface BundleConfig {
    _hid: string;
    type: 'bundle';
    name: string;
    label: string;
    description?: string;
    icon?: string;
    color?: string;
}
