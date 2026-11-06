import type { DisplayLabelMode, IFieldsDisplayWidgetProps } from "herp-types";
import React, { Suspense, useMemo, useState } from "react";
import { Skeleton } from "@mui/material";
import { resolveDefaultDisplayWidget, type DisplayWidgetComponent } from "../displayWidgets/resolveDefaultDisplayWidget";
import { FieldDisplayLabel, resolveDisplayLabel } from "../displayWidgets/FieldDisplayLabel";
import { AppWidgetBoundary } from "./AppWidgetBoundary";
import AppWidgetNotice from "./AppWidgetNotice";
import { AppWidgetLoadError, loadAppWidgetModule, type LoadedAppWidget } from "./loadAppWidgetModule";
import { useAppWidgetType } from "./useAppWidgetType";

/**
 * @file `AppWidgetDisplay`: the display widget of an app-provided widget type — the bundle loaded from its app,
 * or the field's default display with a notice saying why not.
 */

type Props = IFieldsDisplayWidgetProps<unknown>;
type Loader = <P>(url: string, exportName?: string) => Promise<LoadedAppWidget<P>>;

function toLoadError(error: unknown): AppWidgetLoadError {
    return error instanceof AppWidgetLoadError ? error : new AppWidgetLoadError("network", String(error), error);
}

/** The instance option every app display type carries (injected into its configuration schema by the api). */
type LabelledWidget = { configuration?: { displayLabel?: DisplayLabelMode } };

/** Whether a value is worth a label in the `*Hide` label modes. */
function hasValue(value: unknown): boolean {
    if (value === undefined || value === null || value === "") return false;
    return !(Array.isArray(value) && value.length === 0);
}

/**
 * Renders the display widget of an app-provided widget type, or the field's default display with
 * a notice when the app cannot serve it. The props reach the loaded component unchanged; the
 * label and the box around it are the host's (`FieldDisplayLabel`, like every core display
 * widget), governed by the instance's `displayLabel` and the display's field design.
 */
export function AppWidgetDisplay(props: Props & { hid: string; loader?: Loader }) {
    const { hid, loader = loadAppWidgetModule, ...widgetProps } = props;
    const { record, loading } = useAppWidgetType(hid);
    const Fallback = useMemo(() => resolveDefaultDisplayWidget(widgetProps.field), [widgetProps.field]);
    const source = record?.source;
    // Keyed by url so an error for a previous source never shows for the current one.
    const [loadError, setLoadError] = useState<{ url: string; error: AppWidgetLoadError } | null>(null);

    const Lazy = useMemo(() => {
        if (!source?.url || !source.available) {
            return null;
        }
        const url = source.url;
        return React.lazy(() => loader<Props>(url, source.export ?? "default")
            .then((loaded) => ({ default: loaded.Component }))
            .catch((error: unknown) => {
                setLoadError({ url, error: toLoadError(error) });
                return { default: Fallback };
            }));
    }, [source?.url, source?.export, source?.available, loader, Fallback]);

    if (loading) {
        return <Skeleton variant="text" />;
    }
    if (!record) {
        // The registry does not know the type: say so — a silent fallback looks like a broken widget.
        return <>
            <AppWidgetNotice kind="unknown" />
            <Fallback {...widgetProps} />
        </>;
    }
    if (!source) {
        return <Fallback {...widgetProps} />;
    }
    if (!Lazy) {
        return <>
            <AppWidgetNotice kind="unavailable" />
            <Fallback {...widgetProps} />
        </>;
    }

    return (
        <AppWidgetBoundary
            resetKey={`${hid}:${source.url}`}
            fallback={<>
                <AppWidgetNotice kind="crashed" />
                <Fallback {...widgetProps} />
            </>}
        >
            {loadError?.url === source.url && <AppWidgetNotice kind={loadError.error.kind} />}
            <FieldDisplayLabel field={widgetProps.field} hasValue={hasValue(widgetProps.value)} mode={resolveDisplayLabel(widgetProps.widget as LabelledWidget | undefined, widgetProps.display)}>
                <Suspense fallback={<Skeleton variant="text" />}>
                    <Lazy {...widgetProps} />
                </Suspense>
            </FieldDisplayLabel>
        </AppWidgetBoundary>
    );
}

const components = new Map<string, DisplayWidgetComponent>();

/**
 * The display component for a widget type hid the static registry does not know. One stable
 * component per hid; `rendersDocument` is false because the flag is read before the bundle loads.
 */
export function getAppDisplayWidget(hid: string): DisplayWidgetComponent {
    let component = components.get(hid);
    if (!component) {
        const Component: DisplayWidgetComponent = (props: Props) => <AppWidgetDisplay hid={hid} {...props} />;
        Component.displayName = `AppWidgetDisplay(${hid})`;
        Component.rendersDocument = false;
        components.set(hid, Component);
        component = Component;
    }
    return component;
}
