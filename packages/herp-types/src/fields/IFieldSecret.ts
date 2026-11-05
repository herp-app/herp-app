import type { IField, IFieldOptions } from "../IFields.js";
import type { SecretStatus } from "../ISecrets.js";

/**
 * @file The `secret` field type: a password or key kept encrypted in the core's secret store,
 * never in the record, the yml or a workflow. A read shows only its status; a write sends an
 * operation. Only the app that owns the entity can ask the core for the value.
 */

export interface IFieldSecretOptions extends IFieldOptions {

}

export interface IFieldSecret extends IField<IFieldSecretOptions> {
    fieldType: "secret";
}

/** What a read shows of a stored secret. An empty secret is absent from the values. */
export interface ISecretStatusValue {
    $secretStatus: Exclude<SecretStatus, "empty">;
}

/** What a write sends to change a secret. Anything else, or nothing, keeps the stored value. */
export type SecretOperation = { $secret: "set"; value: string } | { $secret: "clear" };

/** Whether a value is a secret operation. */
export function isSecretOperation(value: unknown): value is SecretOperation {
    return typeof value === "object" && value !== null && "$secret" in value;
}

/** Whether a value is the status of a stored secret, as a read shows it. */
export function isSecretStatusValue(value: unknown): value is ISecretStatusValue {
    return typeof value === "object" && value !== null && "$secretStatus" in value;
}
