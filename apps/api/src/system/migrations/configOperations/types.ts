import type { IRequirement } from 'herp-types';
import type { default as FileAdapter, FileData } from '../../../adapters/FileAdapter.js';

/**
 * @file The shapes the config migration writers share: the context every operation gets, the ymls
 * of an entity, a field and a bundle, and an entity yml as the file adapter found it.
 */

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
    /** The entity's remaining configuration (flags, default menu/display, search) — see ENTITY_KEYS. */
    [key: string]: unknown;
}

/** The yml of an entity as the file adapter found it, with where it lies. */
export type EntityFile = FileData<EntityConfig>;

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
    /** What the core of the bundle needs from other bundles. */
    requires?: Array<IRequirement>;
}
