import type { ComponentType, ReactNode } from "react";
import type { AxiosInstance } from "axios";
import type { UseQueryResult } from "@tanstack/react-query";
import type { FieldPath, IDataContextState, IFormFieldState, IFormState, ISchema, ISystemLogMessage, IValues } from "herp-types";
import type { AppQueryOptions } from "./runtime/useAppQuery.js";

/**
 * @file The runtime contract between the herp web app and the widgets apps ship: every hook and
 * component the host provides under `herp-widget`, the types they take, and the props the host
 * gives a panel an app opens in the search palette (`PalettePanelProps`).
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
 * How a palette panel was opened: from a normal search ("<label>: <text>", the start of something
 * new), by its command (`/<command>` with or without text, carrying on), or by the row
 * "Continue: …" (going back to what the panel left, with no text).
 */
export type PalettePanelVia = "search" | "command" | "resume";

/**
 * The props of a palette panel: the component an app's palette entry (`app.paletteEntry(...)` in
 * herp-app) opens inside the search palette (Cmd+K). The host mounts the panel when the entry is
 * chosen and keeps it mounted, hidden, while the palette is closed (by the user or by `hide()`), so
 * work it started (a streamed answer) goes on. Cmd+K shows the same panel again. Going back to the
 * search, or `close()`, unmounts it.
 */
export interface PalettePanelProps {
    /**
     * The text typed in the palette when the entry was chosen; empty when the entry was chosen
     * without text (`/<command>` alone, or the row "Continue: …"). It changes only with `openedAt`.
     */
    question: string;
    /** How the entry was chosen this time; it changes with `openedAt`. */
    via: PalettePanelVia;
    /**
     * When the entry was chosen (milliseconds). A new value while the panel is mounted means it was
     * chosen again: take the new `question` and `via` as a new request.
     */
    openedAt: number;
    /** A `fetch` against the entry's own app api (`/apps/<app>/api` + `path`), as `appFetch` of the runtime. */
    appFetch(path: string, init?: RequestInit): Promise<Response>;
    /** Tells the host there is something new. While the palette is closed, its trigger shows a dot until it opens again. */
    notify(): void;
    /** Asks the host to close the panel and go back to an empty search. The panel is unmounted. */
    close(): void;
    /**
     * Closes the palette and keeps the panel mounted, as when the user closes it: for example after
     * a record link in the panel opened the record. Cmd+K shows the panel again.
     */
    hide(): void;
    /**
     * Offers the way back to this panel: while the palette's search is empty, the palette lists a
     * row "Continue: <label>" at the top, which opens this entry's panel with an empty question. The
     * host keeps the label for the browser tab (also after the panel was unmounted or the page was
     * reloaded). `null` removes the row. Keep the label short, e.g. the last question.
     */
    setResume(label: string | null): void;
    /** Whether the panel can be seen now: false while the palette is closed and the panel waits hidden. */
    visible: boolean;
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
     * The entries of a widget channel (since 1.7.0): a namespaced key in the data context through
     * which widgets, also of different apps, share a passing state, e.g. "a price provider is
     * computing". Inside a form the channel belongs to that form. It is never saved and never
     * synced. The app that names the namespace documents the shape of its entries.
     */
    useContextChannel<T = unknown>(namespace: string): Readonly<Record<string, T>>;
    /** Sets one entry of a widget channel, or removes it with `null` (since 1.7.0). Write only your own entry. */
    useSetContextChannel<T = unknown>(namespace: string): (entry: string, value: T | null) => void;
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
    /**
     * A `fetch` against `/apps/<app>/api`, authenticated as the current user, for answers that
     * arrive in pieces (a server-sent event stream). It returns the Response untouched. Since
     * 1.6.0: a widget that also runs on an older host imports the `herp-widget` namespace and
     * checks `typeof appFetch === "function"` first.
     */
    appFetch(appName: string, path: string, init?: RequestInit): Promise<Response>;
}
