import T from "../../translation/Translation";
import { Alert } from "herp-ui";
import type { AppWidgetLoadErrorKind } from "./loadAppWidgetModule";
import outer from "../../../ui/spacing/outerSpacing.module.css";

/**
 * @file `AppWidgetNotice`: the line above a default widget saying why the app widget it stands in
 * for is not showing.
 */

export type AppWidgetNoticeKind = AppWidgetLoadErrorKind | "unknown" | "unavailable" | "crashed";

const MESSAGES: Record<AppWidgetNoticeKind, string> = {
    unknown: "The widget type of this field is not registered; the app providing it may be missing.",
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
        <Alert severity="warning" variant="outlined" className={outer.mb1} data-testid={`app-widget-notice-${props.kind}`}>
            <T>{MESSAGES[props.kind]}</T> <T>Showing the default widget instead.</T>
        </Alert>
    );
}
