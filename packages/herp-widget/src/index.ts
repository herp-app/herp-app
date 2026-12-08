import type { HerpWidgetRuntime } from "./contract.js";

/**
 * @file `herp-widget` — what a widget imports.
 *
 * This module has no implementation of its own: the host web app provides every value below at
 * runtime (see `HerpWidgetRuntime`), and the browser resolves the bare `herp-widget` import to the
 * host's implementation through the import map. A widget build must therefore mark `herp-widget`
 * as external — `defineWidgetConfig` from `herp-widget/vite` does.
 *
 * The declarations here give a widget the types; `lib/index.js` is empty on purpose.
 */

export type * from "./types.js";
export type {
    ConfigurationQueryOptions,
    FormActions,
    FormChangeListener,
    HerpWidgetRuntime,
    OpenRecordOptions,
    OutlinedFieldsetProps,
    PalettePanelProps,
    PalettePanelVia,
    SystemLogMessageActions,
    TranslationReplacements,
    ViewedFile,
} from "./contract.js";
export type { AppQueryOptions } from "./runtime/useAppQuery.js";

export declare const HERP_WIDGET_API_VERSION: HerpWidgetRuntime["HERP_WIDGET_API_VERSION"];

export declare const useFormField: HerpWidgetRuntime["useFormField"];
export declare const useFormAllFields: HerpWidgetRuntime["useFormAllFields"];
export declare const useFormInitialValues: HerpWidgetRuntime["useFormInitialValues"];
export declare const useFormSchema: HerpWidgetRuntime["useFormSchema"];
export declare const useFormCollaborationId: HerpWidgetRuntime["useFormCollaborationId"];
export declare const useFormOnChange: HerpWidgetRuntime["useFormOnChange"];
export declare const useFormActions: HerpWidgetRuntime["useFormActions"];
export declare const useSharedDocumentVersion: HerpWidgetRuntime["useSharedDocumentVersion"];

export declare const useMergedDataContext: HerpWidgetRuntime["useMergedDataContext"];
export declare const useContextChannel: HerpWidgetRuntime["useContextChannel"];
export declare const useSetContextChannel: HerpWidgetRuntime["useSetContextChannel"];
export declare const useDisplayTimeZone: HerpWidgetRuntime["useDisplayTimeZone"];
export declare const useConfiguration: HerpWidgetRuntime["useConfiguration"];
export declare const t: HerpWidgetRuntime["t"];
export declare const useT: HerpWidgetRuntime["useT"];
export declare const T: HerpWidgetRuntime["T"];
export declare const useSystemLogMessage: HerpWidgetRuntime["useSystemLogMessage"];
export declare const OutlinedFieldset: HerpWidgetRuntime["OutlinedFieldset"];
export declare const useOpenRecord: HerpWidgetRuntime["useOpenRecord"];
export declare const useOpenFile: HerpWidgetRuntime["useOpenFile"];

export declare const createAppApi: HerpWidgetRuntime["createAppApi"];
export declare const useAppApi: HerpWidgetRuntime["useAppApi"];
export declare const useAppQuery: HerpWidgetRuntime["useAppQuery"];
export declare const appFetch: HerpWidgetRuntime["appFetch"];
