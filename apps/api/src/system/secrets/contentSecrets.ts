import _ from 'lodash';
import { isSecretOperation } from 'herp-types';
import type { SecretOperation } from 'herp-types';
import type { IValues } from '../fields/BaseCollection.js';
import type { IField } from '../fields/Field.js';
import type { FieldPath } from '../schemas/ISchema.js';
import type SchemaBase from '../schemas/SchemaBase.js';
import FieldService from '../fields/FieldService.js';
import { isFieldDefinition } from '../fields/storedReferences.js';
import { eachFieldDeep } from '../schemas/SchemaUtils.js';
import { isWalkable } from '../utils/valuePaths.js';
import ValidationError, { ValidationErrorType } from '../schemas/ValidationError.js';
import { SecretStoreError } from './ISecretStore.js';
import SecretService from './SecretService.js';

/**
 * @file The `secret` fields of content records: which fields a schema has, the operations a write
 * sends for them, carrying them out after the record is written, and the status a read shows. A
 * secret's owner is its record's hid, its path the field names down to it. Secret fields in lists
 * are refused for now, because list items get new ids on every read (FieldMultiple). This also
 * holds for a list or a keyValue whose items are secrets themselves (a keyValue of secrets, a list
 * of secrets, a keyValue of lists of secrets). Items given as the hid of a registered field count
 * too, also when the field behind the hid is a document that holds a secret. An operation there
 * answers 400, so it is never dropped without a word.
 */

export interface ISecretField {
    path: FieldPath;
    optional: boolean;
    /**
     * The field is part of a list item (multiple, keyValue), or it is the items field of a list or a
     * keyValue. Then `path` is the path of the list or the keyValue. Not supported yet.
     */
    inList: boolean;
}

export interface ISecretOperationAt {
    path: FieldPath;
    operation: SecretOperation;
}

/** Per schema instance, so a configuration reload is picked up by itself. */
const secretFieldCache = new WeakMap<SchemaBase, ReadonlyArray<ISecretField>>();

/** The secret fields of a schema, nested documents included, and the items fields that are a secret. */
export function secretFields(schema: SchemaBase): ReadonlyArray<ISecretField> {
    const cached = secretFieldCache.get(schema);
    if (cached) {
        return cached;
    }
    const fields: ISecretField[] = [];
    eachFieldDeep(schema, (path, _fieldName, field, schemaPath) => {
        if (field.fieldType === 'secret') {
            fields.push({ path, optional: field.optional === true, inList: schemaPath.includes('items') });
        }
        const itemsSecret = secretOfItems(field);
        if (itemsSecret) {
            fields.push({ path, optional: itemsSecret.optional === true, inList: true });
        }
    });
    secretFieldCache.set(schema, fields);
    return fields;
}

/**
 * The secret under a field's items, if there is one. eachFieldDeep never hands an items field to its
 * adjuster (only the fields of an inline items document), so a keyValue of secrets or a list of
 * secrets is only found here. The chain goes down from a list or a keyValue to its items, and again
 * while the items are a list or a keyValue too. eachFieldDeep also does not follow items given as a
 * hid, as yml gives the items of a keyValue. Such a field is looked up in the FieldService and
 * searched as a whole, with its fields and its items. `seen` holds the hids already looked up, so a
 * loop of hids ends.
 */
function secretOfItems(field: IField, seen: Set<string> = new Set()): IField | undefined {
    const items = field.items;
    if (isFieldDefinition(items)) {
        // eachFieldDeep walks the fields of an inline items document itself. Only the items go on here.
        return items.fieldType === 'secret' ? items : secretOfItems(items, seen);
    }
    return secretInside(definitionOf(items, seen), seen);
}

/** The secret a field is, or the first one it holds in its fields or its items, at any depth. */
function secretInside(field: IField | undefined, seen: Set<string>): IField | undefined {
    if (!field) {
        return undefined;
    }
    if (field.fieldType === 'secret') {
        return field;
    }
    const children = isWalkable(field.fields) ? Object.values(field.fields) : [];
    for (const child of [...children, field.items]) {
        const found = secretInside(definitionOf(child, seen), seen);
        if (found) {
            return found;
        }
    }
    return undefined;
}

/** A field definition, inline or given as the hid of a registered field. A hid in `seen` gives undefined. */
function definitionOf(value: unknown, seen: Set<string>): IField | undefined {
    if (isFieldDefinition(value)) {
        return value;
    }
    if (typeof value !== 'string' || seen.has(value)) {
        return undefined;
    }
    seen.add(value);
    return FieldService.getInstance().getFieldById(value)?.getDefinition();
}

/** Whether `path` names a secret field of the schema that can hold a value. */
export function isSecretFieldPath(schema: SchemaBase, path: ReadonlyArray<string>): boolean {
    return secretFields(schema).some((field) => !field.inList && _.isEqual(field.path, path));
}

/**
 * The operations a write payload sends for the schema's secret fields. A field that is absent or
 * sends the status it read keeps its value. An operation anywhere else, a list item included, is
 * refused. This is also true for an entry of a keyValue of secrets or an item of a list of secrets.
 * Payloads of schemas without any secret field (also none in a list) are not walked.
 */
export function collectSecretOperations(schema: SchemaBase, payload: IValues): Array<ISecretOperationAt> {
    const fields = secretFields(schema);
    if (fields.length === 0) {
        return [];
    }
    const allowed = fields.filter((field) => !field.inList);
    const operations: Array<ISecretOperationAt> = [];
    for (const found of findSecretOperations(payload, [])) {
        if (!allowed.some((field) => _.isEqual(field.path, found.path))) {
            throw new ValidationError({ path: found.path, message: 'This field cannot take a secret here' });
        }
        operations.push(found);
    }
    return operations;
}

/**
 * On create, a secret field that is not optional needs a value. The field cannot check this
 * itself: the update path rebuilds the record in create mode, where no secret is part of it. A
 * field inside a document that the payload leaves out is not required.
 */
export function assertRequiredSecrets(schema: SchemaBase, payload: IValues, operations: ReadonlyArray<ISecretOperationAt>): void {
    for (const field of secretFields(schema)) {
        if (field.optional || field.inList) {
            continue;
        }
        const parent = field.path.slice(0, -1);
        if (parent.length > 0 && _.get(payload, parent) === undefined) {
            continue;
        }
        const operation = operations.find((entry) => _.isEqual(entry.path, field.path))?.operation;
        if (operation?.$secret !== 'set') {
            throw new ValidationError({ path: field.path, type: ValidationErrorType.required, message: 'A value is required' });
        }
    }
}

/**
 * Refuses a write that would set a secret while the store cannot take one, before the record is
 * written. So a missing keyring does not leave a record behind whose secret failed.
 */
export async function assertSecretsWritable(operations: ReadonlyArray<ISecretOperationAt>): Promise<void> {
    if (!operations.some((entry) => entry.operation.$secret === 'set')) {
        return;
    }
    const state = await SecretService.getInstance().state();
    if (state === 'unconfigured') {
        throw new SecretStoreError(state, 'No secret can be stored: secrets.keyPath is not configured.');
    }
    if (state === 'key-missing' || state === 'key-mismatch') {
        throw new SecretStoreError(state, 'No secret can be stored: the secret keyring cannot be used. See the system log.');
    }
}

/** Carries out the operations for the record `owner`, after the record was written. */
export async function applySecretOperations(owner: string, operations: ReadonlyArray<ISecretOperationAt>, actor: string): Promise<void> {
    const service = SecretService.getInstance();
    for (const { path, operation } of operations) {
        if (operation.$secret === 'set') {
            await service.set({ owner, path }, operation.value, actor);
        } else {
            await service.clear({ owner, path }, actor);
        }
    }
}

/**
 * Puts the status of each stored secret into the read values, as `{ $secretStatus }` at the
 * field's path. One query for all records; nothing happens for a schema without secret fields.
 */
export async function attachSecretStatuses(schema: SchemaBase, outputs: ReadonlyArray<IValues | undefined>): Promise<void> {
    const fields = secretFields(schema).filter((field) => !field.inList);
    if (fields.length === 0) {
        return;
    }
    const records = outputs.filter((output): output is IValues => !!output && output._hid !== undefined && output._hid !== null);
    if (records.length === 0) {
        return;
    }
    const statuses = await SecretService.getInstance().statuses(records.map((output) => String(output._hid)));
    for (const output of records) {
        const forOwner = statuses.get(String(output._hid));
        for (const field of fields) {
            const status = forOwner?.get(field.path.join('/'));
            if (status) {
                _.set(output, field.path, { $secretStatus: status });
            } else {
                _.unset(output, field.path);
            }
        }
    }
}

function findSecretOperations(value: unknown, path: FieldPath): Array<ISecretOperationAt> {
    if (isSecretOperation(value)) {
        return [{ path, operation: value }];
    }
    // Only plain objects and arrays hold field values; ids, dates and buffers are leaves.
    if (typeof value !== 'object' || value === null || (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype)) {
        return [];
    }
    return Object.entries(value).flatMap(([key, child]) => findSecretOperations(child, [...path, key]));
}
