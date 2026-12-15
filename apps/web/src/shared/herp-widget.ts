/**
 * @file The host's implementation of the `herp-widget` runtime, served at /herp-shared/herp-widget.js.
 *
 * A widget bundle imports `herp-widget`; the import map resolves it to this module, so the widget
 * runs on the very same form atoms, data context, display zone, translation and query client as a
 * built-in widget. `herp-widget.check.ts` type-checks this file against the SDK contract.
 */
export { HERP_WIDGET_API_VERSION } from "herp-widget/version";

export {
    useFormField,
    useFormAllFields,
    useFormInitialValues,
    useFormSchema,
    useFormCollaborationId,
    useFormOnChange,
    useFormActions,
} from "../components/forms/formContext/FormContext";

export { useSharedDocumentVersion } from "../utils/sharedDocumentVersionContext";
export { useMergedDataContext } from "../app/dataContext/DataContext";
export { useContextChannel, useSetContextChannel } from "../app/dataContext/contextChannel";
export { useDisplayTimeZone } from "../utils/displayTimeZone";
export { default as useConfiguration } from "../utils/useConfiguration";
export { t, useT, default as T } from "../components/translation/Translation";
export { useSystemLogMessage } from "../components/systemLogMessages/SystemLogMessagesContext";
export { default as OutlinedFieldset } from "../components/forms/fieldsLayer/OutlinedFieldset";
export { useOpenRecord } from "../components/records/openRecord";
export { useOpenFile } from "../components/assets/openFile";

export { appFetch, createAppApi, useAppApi, useAppQuery } from "herp-widget/runtime";
