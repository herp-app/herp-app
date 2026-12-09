import type { IAppNodeConfiguration, IField } from "herp-types";
import type { HerpAppNode } from "herp-app";

/**
 * @file What the invoice app's nodes need from the app (mockable in specs), the field helper for
 * node contracts, and small readers for the raw record values a workflow hands in.
 */

export const BUNDLE = "Bundle.6b166fc79df068864b25f42b";

/** The slice of HerpApp a node registration needs. */
export interface INodeHost {
    node<TInputs, TOutputs extends Record<string, unknown>, TConfig>(
        configuration: IAppNodeConfiguration,
    ): HerpAppNode<TInputs, TOutputs, TConfig>;
}

/** A node field. Same hid scheme as the core's node fields: the designer renders node contracts
 *  through <Form>, whose widgets dereference `_hid`. */
export function nodeField(name: string, fieldType: string, label: string, optional = false, extra: Partial<IField> = {}): IField {
    return { _hid: `workflowNodeField.${name}`, type: "field", bundle: BUNDLE, name, fieldType, label, optional, ...extra } as IField;
}

/** A plain object, or undefined for anything else (a hid, a list, null). */
export function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

export function asString(value: unknown): string | undefined {
    if (typeof value === "string") {
        const trimmed = value.trim();
        return trimmed.length > 0 ? trimmed : undefined;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
        return String(value);
    }
    return undefined;
}

export function asNumber(value: unknown): number | undefined {
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
        return Number(value);
    }
    return undefined;
}

/** The amount of a measure value ({ amount, unit }), or of a plain number. */
export function measureAmount(value: unknown): number | undefined {
    const record = asRecord(value);
    return record ? asNumber(record.amount) : asNumber(value);
}

/** The unit of a measure value, for money the currency. */
export function measureUnit(value: unknown): string | undefined {
    return asString(asRecord(value)?.unit);
}
