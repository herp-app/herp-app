import type { ILayout, ILayoutConfiguration, ISchema, LayoutField } from "herp-types";
import { parseWorkflowUserForm, workflowUserFormSchema } from "herp-types";

export interface IWorkflowTaskFormConfig {
    schema: ISchema;
    layouts?: LayoutField;
}

function hidOf(value: unknown): string {
    if (typeof value === "string") return value;
    if (value && typeof value === "object" && typeof (value as { _hid?: unknown })._hid === "string") {
        return (value as { _hid: string })._hid;
    }
    return "";
}

/**
 * Render configuration of a task's stored `formSchema`: the embedded schema
 * (same hydration the submission validation uses) plus the designer layout
 * rebuilt into the `layouts` prop the Form component expects. The blob's
 * wire form stores the slot mapping under `form.layouts[]` with the layout
 * as a hid string — rendering swaps in the snapshotted `layout` document so
 * no `/layouts` fetch is ever needed. Legacy plain-schema tasks render
 * without layouts (default field order). `undefined` = unreadable, broken
 * or empty form — the caller must show an error instead of an empty dialog.
 */
export function workflowTaskFormConfig(formSchema: unknown): IWorkflowTaskFormConfig | undefined {
    const parsed = parseWorkflowUserForm(formSchema);
    if (!parsed || parsed.kind === "empty") return undefined;
    let schema: ISchema;
    try {
        schema = workflowUserFormSchema(parsed);
    } catch {
        return undefined;
    }
    if (Object.keys(schema).length === 0) return undefined;
    if (parsed.kind === "legacy") return { schema };

    const { blob } = parsed;
    const layout = blob.layout;
    if (!layout) return { schema };
    const layoutHid = hidOf(layout);
    // Wire shape: `layouts[].layout` is a hid string into the snapshot.
    const entries = (blob.form.layouts ?? []) as unknown as Array<{ layout?: unknown; slots?: ILayoutConfiguration["slots"] }>;
    const layouts: LayoutField = [];
    for (const entry of entries) {
        if (hidOf(entry.layout) !== layoutHid) continue;
        layouts.push({ layout: layout as ILayout, slots: entry.slots ?? [] });
    }
    return { schema, layouts: layouts.length > 0 ? layouts : undefined };
}
