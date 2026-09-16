import { Alert } from "@mui/material";
import T from "../../translation/Translation";
import type { AppWidgetLoadErrorKind } from "./loadAppWidgetModule";

export type AppWidgetNoticeKind = AppWidgetLoadErrorKind | "unavailable" | "crashed";

const MESSAGES: Record<AppWidgetNoticeKind, string> = {
    unavailable: "The app providing this widget is not installed or not running.",
    network: "The widget could not be loaded from its app.",
    missingExport: "The widget bundle does not export the configured component.",
    versionMismatch: "The widget was built for another version of the widget API.",
    untrustedUrl: "The widget source is not served by an app.",
    crashed: "The widget failed while rendering.",
};

/** A compact line above the default widget saying why the app widget is not showing. */
export default function AppWidgetNotice(props: { kind: AppWidgetNoticeKind }) {
    return (
        <Alert severity="warning" variant="outlined" sx={{ py: 0, mb: 1 }} data-testid={`app-widget-notice-${props.kind}`}>
            <T>{MESSAGES[props.kind]}</T> <T>Showing the default widget instead.</T>
        </Alert>
    );
}
