import type { FieldPath, IField, IRecordCapabilities, ISchema } from "herp-types";
import type React from "react";
import { Box } from "@mui/material";
import { cloneElement, useCallback, useMemo } from "react";

/**
 * @file The read-only fields of a form: the fields of a loaded record the viewer may read but not
 * change (`_can.readOnlyFields`), rendered read-only.
 */

/** The capabilities (`_can`) a loaded record carries, if it carries any. */
export function recordCapabilities(values: unknown): IRecordCapabilities | undefined {
    if (typeof values !== "object" || values === null) return undefined;
    const can = (values as { _can?: unknown })._can;
    return typeof can === "object" && can !== null ? can as IRecordCapabilities : undefined;
}

function disabledField(field: IField): IField {
    return { ...field, options: { ...(field.options ?? {}), disabled: true } };
}

function markReadOnly(schema: ISchema, path: ReadonlyArray<string>): ISchema {
    const [name, ...rest] = path;
    const field = schema[name];
    if (!field) return schema;
    if (rest.length === 0) return { ...schema, [name]: disabledField(field) };
    // A path below a field reaches into a document's own fields; other nestings (multiple,
    // block items) keep their widget's own state.
    if (field.fieldType === "document" && typeof field.fields === "object" && field.fields !== null) {
        return { ...schema, [name]: { ...field, fields: markReadOnly(field.fields as ISchema, rest) } };
    }
    return schema;
}

/**
 * The effective schema of a form on one record: the entity schema with every field the record's
 * `readOnlyFields` names flagged `options.disabled` — the read-only flag the widgets and the
 * validator already know (a disabled field is never required). Copy-on-write: the schema comes
 * back as it is when nothing is read-only.
 */
export function withReadOnlyFields(schema: ISchema, readOnlyFields: ReadonlyArray<string> | undefined): ISchema {
    if (!readOnlyFields || readOnlyFields.length === 0) return schema;
    return readOnlyFields.reduce((current, path) => markReadOnly(current, path.split(".")), schema);
}

type FieldWrapper = (props: { children: React.ReactElement, path: FieldPath }) => React.ReactElement;

/** The keys a read-only field lets through: Tab moves on through the form, Escape closes what is open. */
const PASSING_KEYS: ReadonlySet<string> = new Set(["Tab", "Escape"]);

/**
 * Stops an input event before it reaches the widget of a read-only field. A native disabled
 * fieldset turns off native controls only; a widget built from other elements keeps listening
 * unless it reads `options.disabled` itself — a select that opens on a mouse-down on a div, a
 * tag whose delete icon is an svg with a click handler. Stopped in the capture phase, the event
 * never reaches them. Tab and a link inside the field still lead on. A Ctrl or Cmd shortcut is
 * stopped as well, since a widget may edit on one; the page's window listeners (the Ctrl+K /
 * Cmd+K command palette) get a copy of it instead.
 */
function stopInput(event: React.SyntheticEvent): void {
    if (event.target instanceof Element && event.target.closest("a[href]")) return;
    const keyboard = event.nativeEvent instanceof KeyboardEvent ? event.nativeEvent : undefined;
    if (keyboard && PASSING_KEYS.has(keyboard.key)) return;
    event.preventDefault();
    event.stopPropagation();
    // Dispatched on window, past the React root, so the copy does not enter the frame again.
    if (keyboard && (keyboard.ctrlKey || keyboard.metaKey)) window.dispatchEvent(new KeyboardEvent(keyboard.type, keyboard));
}

/**
 * The frame of one read-only field. A form layout hands its per-placement props (a widget
 * override, a label placement) to the element it places, which is this frame; they are passed on
 * to the field inside.
 */
export function ReadOnlyField({ children, ...placement }: { children: React.ReactElement } & Record<string, unknown>): React.ReactElement {
    return <Box
        component="fieldset"
        disabled
        onMouseDownCapture={stopInput}
        onClickCapture={stopInput}
        onKeyDownCapture={stopInput}
        onKeyUpCapture={stopInput}
        onCutCapture={stopInput}
        onPasteCapture={stopInput}
        onDropCapture={stopInput}
        sx={{
            border: "none", m: 0, p: 0, minInlineSize: 0,
            "& .MuiInputBase-root, & .MuiInputLabel-root, & .MuiFormLabel-root": { color: "text.disabled" },
        }}
    >
        {Object.keys(placement).length > 0 ? cloneElement(children, placement) : children}
    </Box>;
}

/**
 * The form schema and field wrapper of a record's read-only fields (see `withReadOnlyFields`).
 * The string, markdown, enumeration, date and reference widgets read `options.disabled` and
 * render the field disabled. Not every widget does, so each read-only top-level field also sits
 * in a frame: a native disabled fieldset — the switch FormSection uses when the whole record is
 * read-only — that also stops mouse, click, key, cut, paste and drop input before it reaches a
 * widget built from other elements (see `stopInput`). Text that arrives without such an event
 * (dictation, an input method) still reaches a contenteditable, so a widget that edits in one
 * must read `options.disabled` itself, as the markdown editor does.
 * A read-only path below a top-level field (a field of a document) is flagged in the schema
 * only: the frame reaches the top level, so such a field is read-only where its widget reads
 * the flag. A path below a multiple's or a block's items is not flagged at all. Either way the
 * server drops a change to it on save.
 */
export function useReadOnlyFields(schema: ISchema | undefined, values: unknown): { schema: ISchema | undefined, fieldWrapper: FieldWrapper | undefined } {
    const readOnly = recordCapabilities(values)?.readOnlyFields;
    // Keyed by content: a reload brings a fresh array with the same fields.
    const readOnlyKey = readOnly ? [...readOnly].sort().join("\n") : "";
    const readOnlyPaths = useMemo(() => (readOnlyKey ? readOnlyKey.split("\n") : []), [readOnlyKey]);

    const effectiveSchema = useMemo(
        () => (schema ? withReadOnlyFields(schema, readOnlyPaths) : schema),
        [schema, readOnlyPaths],
    );

    const wrapReadOnly = useCallback<FieldWrapper>(({ children, path }) => {
        if (!readOnlyPaths.includes(path.join("."))) return children;
        return <ReadOnlyField>{children}</ReadOnlyField>;
    }, [readOnlyPaths]);

    return { schema: effectiveSchema, fieldWrapper: readOnlyPaths.length > 0 ? wrapReadOnly : undefined };
}
