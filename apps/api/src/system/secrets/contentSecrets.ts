import _ from 'lodash';
import { isSecretOperation } from 'herp-types';
import type { SecretOperation } from 'herp-types';
import type { IValues } from '../fields/BaseCollection.js';
import type { FieldPath } from '../schemas/ISchema.js';
import type SchemaBase from '../schemas/SchemaBase.js';
import { eachFieldDeep } from '../schemas/SchemaUtils.js';
import ValidationError, { ValidationErrorType } from '../schemas/ValidationError.js';
import { SecretStoreError } from './ISecretStore.js';
import SecretService from './SecretService.js';

/**
 * @file The `secret` fields of content records: which fields a schema has, the operations a write
 * sends for them, carrying them out after the record is written, and the status a read shows. A
 * secret's owner is its record's hid, its path the field names down to it. Secret fields in lists
 * are refused for now, because list items get new ids on every read (FieldMultiple).
 */

export interface ISecretField {
    path: FieldPath;
    optional: boolean;
    /** The field is part of a list item (multiple, keyValue): not supported yet. */
    inList: boolean;
}

export interface ISecretOperationAt {
    path: FieldPath;
    operation: SecretOperation;
}

/** Per schema instance, so a configuration reload is picked up by itself. */
const secretFieldCache = new WeakMap<SchemaBase, ReadonlyArray<ISecretField>>();

/** The secret fields of a schema, nested documents included. */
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
    });
    secretFieldCache.set(schema, fields);
    return fields;
}

/** Whether `path` names a secret field of the schema that can hold a value. */
export function isSecretFieldPath(schema: SchemaBase, path: ReadonlyArray<string>): boolean {
    return secretFields(schema).some((field) => !field.inList && _.isEqual(field.path, path));
}

/**
 * The operations a write payload sends for the schema's secret fields. A field that is absent or
 * sends the status it read keeps its value. An operation anywhere else, a list item included, is
 * refused. Payloads of schemas without secret fields are not walked.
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
