import type { IFieldsInputWidgetProps } from "herp-types";
import React, { Suspense, useMemo, useState } from "react";
import { Skeleton } from "@mui/material";
import { resolveDefaultInputWidget, type InputWidgetComponent } from "../inputWidgets/resolveDefaultInputWidget";
import FieldFrame, { type FieldFrameMode } from "../FieldFrame";
import { AppWidgetBoundary } from "./AppWidgetBoundary";
import AppWidgetNotice from "./AppWidgetNotice";
import { AppWidgetLoadError, loadAppWidgetModule, type LoadedAppWidget } from "./loadAppWidgetModule";
import { useAppWidgetType } from "./useAppWidgetType";

/**
 * @file `AppWidgetInput`: the input widget of an app-provided widget type — the bundle loaded from its app,
 * or the field's default widget with a notice saying why not.
 */

type Props = IFieldsInputWidgetProps<unknown>;
type Loader = <P>(url: string, exportName?: string) => Promise<LoadedAppWidget<P>>;

function toLoadError(error: unknown): AppWidgetLoadError {
    return error instanceof AppWidgetLoadError ? error : new AppWidgetLoadError("network", String(error), error);
}

/** The instance options every app widget type carries (injected into its configuration schema by the api). */
interface SharedInputOptions {
    hideLabel?: boolean;
    frame?: FieldFrameMode;
}

/**
 * Renders the input widget of an app-provided widget type, or the field's default widget with a
 * notice when the app cannot serve it. The props reach the loaded component unchanged; the frame
 * around it (card, fieldset or none — with the field's label and description) is the host's:
 * the instance's `frame`, else the widget type's, else a card for a document field and a
 * fieldset for any other. A widget draws no frame of its own.
 */
export function AppWidgetInput(props: Props & { hid: string; loader?: Loader }) {
    const { hid, loader = loadAppWidgetModule, ...widgetProps } = props;
    const { record, loading } = useAppWidgetType(hid);
    const options = (widgetProps.widget?.configuration ?? {}) as SharedInputOptions;
    const frame: FieldFrameMode = options.frame ?? record?.frame ?? (widgetProps.field.fieldType === "document" ? "card" : "fieldset");
    const Fallback = useMemo(() => resolveDefaultInputWidget(widgetProps.field), [widgetProps.field]);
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
        return <Skeleton variant="rounded" height={40} />;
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
            <FieldFrame
                mode={frame}
                id={String(widgetProps.field._hid)}
                label={options.hideLabel ? undefined : widgetProps.field.label}
                description={widgetProps.field.description}
                required={!widgetProps.field.optional}
                error={Boolean(widgetProps.errorShow && widgetProps.error)}
            >
                {loadError?.url === source.url && <AppWidgetNotice kind={loadError.error.kind} />}
                <Suspense fallback={<Skeleton variant="rounded" height={40} />}>
                    <Lazy {...widgetProps} />
                </Suspense>
            </FieldFrame>
        </AppWidgetBoundary>
    );
}

const components = new Map<string, InputWidgetComponent>();

/**
 * The input component for a widget type hid the static registry does not know. One stable
 * component per hid, so React keeps the widget mounted across renders; `hasDataInput` is false
 * because the flag is read before the bundle is loaded.
 */
export function getAppInputWidget(hid: string): InputWidgetComponent {
    let component = components.get(hid);
    if (!component) {
        const Component: InputWidgetComponent = (props: Props) => <AppWidgetInput hid={hid} {...props} />;
        Component.displayName = `AppWidgetInput(${hid})`;
        Component.hasDataInput = false;
        components.set(hid, Component);
        component = Component;
    }
    return component;
}
