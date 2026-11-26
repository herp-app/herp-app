import type { ComponentType, ReactNode } from "react";
import type { AxiosInstance } from "axios";
import type { UseQueryResult } from "@tanstack/react-query";
import type { FieldPath, IDataContextState, IFormFieldState, IFormState, ISchema, ISystemLogMessage, IValues } from "herp-types";
import type { AppQueryOptions } from "./runtime/useAppQuery.js";

/**
 * @file The runtime contract between the herp web app and the widgets apps ship: every hook and
 * component the host provides under `herp-widget`, and the types they take.
 */

/** Everything a widget may do to the form it lives in. Each method is a no-op outside a form. */
export interface FormActions {
    setValue: (p: { fieldPath: FieldPath; value: unknown; userId?: string; silent?: boolean }) => void;
    setBlock: (p: { fieldPath: FieldPath; selectedKey?: string; userId?: string; silent?: boolean }) => void;
    setError: (fieldPath: FieldPath, error: string) => void;
    removeError: (fieldPath: FieldPath) => void;
    removeAllErrors: () => void;
    showError: (fieldPath: FieldPath) => void;
    clearCollaboration: () => void;
    touched: (fieldPath: FieldPath) => void;
    validateAll: () => void;
    setEditors: (fieldPath: FieldPath, users: string[]) => void;
    setFocus: (fieldPath: FieldPath, userId?: string) => void;
    addValueToMultiple: (p: { fieldPath: FieldPath; schemaPath: FieldPath; value?: unknown; userId?: string }) => void;
    removeValueFromMultiple: (p: { fieldPath: FieldPath; schemaPath: FieldPath; userId?: string }) => void;
    setPresence: (users: IFormState["presence"]) => void;
    setCollaborators: (users: IFormState["collaborators"]) => void;
    setRenderedFields: (renderedFields: IFormState["renderedFields"], collaborators: IFormState["collaborators"]) => void;
}

export type FormChangeListener = (state: IFormState) => void;

export interface SystemLogMessageActions {
    /** Adds a message to the system log; `sendToServer` also records it server-side. */
    addMessage: (message: ISystemLogMessage, sendToServer?: boolean) => void;
    closeMessage: (id: string) => void;
    clearAll: () => void;
}

export type TranslationReplacements = { [key: string]: string | number };

/** The outlined frame composite input widgets (asset, reference, document …) render in. */
export interface OutlinedFieldsetProps {
    id?: string;
    /** Legend; without it the frame is hidden. */
    label?: ReactNode;
    required?: boolean;
    error?: boolean;
    children: ReactNode;
}

/** How `useOpenRecord` shows a record: in a modal over the current tab (default), in a new tab, or in a split pane. */
export interface OpenRecordOptions {
    mode?: "modal" | "tab" | "pane";
}

/** A file a widget hands to the host's viewer: its bytes and the name it is shown and saved under. */
export interface ViewedFile {
    blob: Blob;
    filename: string;
    /** The media type, when the blob does not carry it (`blob.type` is empty). */
    contentType?: string;
}

/** The react-query options a widget may pass through — the plain-value subset every host accepts. */
export interface ConfigurationQueryOptions {
    enabled?: boolean;
    staleTime?: number;
    cacheTime?: number;
    refetchInterval?: number | false;
    retry?: boolean | number;
    refetchOnWindowFocus?: boolean;
}

/**
 * The runtime the host web app provides under the bare specifier `herp-widget`.
 *
 * A widget bundle imports these like any module; in the browser the import map resolves them to
 * the host's own implementations, so a widget runs inside the host's form, data context,
 * translation and query client. The host type-checks its implementation against this interface,
 * which is what keeps host and SDK from drifting apart.
 */
export interface HerpWidgetRuntime {
    /** The contract version the host implements. */
    HERP_WIDGET_API_VERSION: string;

    // ── Form ────────────────────────────────────────────────────────────
    /** One field's state; subscribes only to that field (the hot path for typing). */
    useFormField(fieldPath: string): IFormFieldState | undefined;
    /** Every rendered field's state; re-renders on any change, use only when iterating all fields. */
    useFormAllFields(): Record<string, IFormFieldState>;
    /** The record as the form was opened with — `_hid` is the content id. */
    useFormInitialValues(): IValues;
    useFormSchema(): ISchema;
    useFormCollaborationId(): string | undefined;
    /** Fires on any form change (values, meta, collaborators, presence). Debounce heavy work. */
    useFormOnChange(callback: FormChangeListener): void;
    useFormActions(): FormActions;
    /** Getter for the collaboration document version, to correlate a computation with an input state. */
    useSharedDocumentVersion(): () => number | null;

    // ── Context, configuration, translation, diagnostics ────────────────
    /** The merged data context chain (currentUser, contentId, …) the widget renders in. */
    useMergedDataContext(): IDataContextState;
    /**
     * The display zone as an IANA name (since 1.5.0): the zone of the user, else of the tenant,
     * else "UTC". Pass it to the herp-times functions. Never show a date in the browser zone.
     */
    useDisplayTimeZone(): string;
    /** A cached GET of a core configuration endpoint (path starts with `/`, e.g. `/fieldWidgets/types/<hid>`). */
    useConfiguration<R>(backendPath?: string, options?: ConfigurationQueryOptions): UseQueryResult<R, unknown>;
    t(textId: string, replace?: TranslationReplacements): string;
    useT(): (textId: string, replace?: TranslationReplacements) => string;
    /** Translates its text child. */
    T: ComponentType<{ children: string; replace?: TranslationReplacements }>;
    /** Diagnostics go to the system log, never to a notification. */
    useSystemLogMessage(): SystemLogMessageActions;
    /** The notched fieldset frame with the label in the legend — how a composite widget sits in a form. */
    OutlinedFieldset: ComponentType<OutlinedFieldsetProps>;
    /**
     * Opens any record by its hid with the entity's default display — in a modal over the current
     * tab by default. A widget that shows a computed value can this way lead to the record behind
     * it without knowing what renders that record.
     */
    useOpenRecord(): (hid: string, options?: OpenRecordOptions) => void;
    /**
     * Shows a file in the host's viewer — the modal assets open in — with a download button: what
     * the browser can show (pictures, PDF, video, audio, text). A type it cannot show is downloaded
     * at once. Text is shown as plain text, never rendered: an html file does not run.
     */
    useOpenFile(): (file: ViewedFile) => void;

    // ── The widget's own app ────────────────────────────────────────────
    /** An axios instance bound to `/apps/<app>/api`, authenticated as the current user. */
    createAppApi(appName: string): AxiosInstance;
    /** `createAppApi` memoised per app name. */
    useAppApi(appName: string): AxiosInstance;
    useAppQuery<TData = unknown>(options: AppQueryOptions<TData>): UseQueryResult<TData, unknown>;
}
