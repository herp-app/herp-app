import type { DisplayLabelMode, IFieldsDisplayWidgetProps, IValues } from "herp-types";
import { resolveLabelPlacement } from "herp-types/utils";
import React, { Suspense, useMemo, useState } from "react";
import { Skeleton } from "@mui/material";
import { refineListDisplayWidget, resolveDefaultDisplayWidget, type DisplayWidgetComponent } from "../displayWidgets/resolveDefaultDisplayWidget";
import { FieldDisplayLabel, resolveDisplayLabel } from "../displayWidgets/FieldDisplayLabel";
import { AppWidgetBoundary } from "./AppWidgetBoundary";
import AppWidgetNotice from "./AppWidgetNotice";
import { AppWidgetLoadError, loadAppWidgetModule, type LoadedAppWidget } from "./loadAppWidgetModule";
import { useAppWidgetType } from "./useAppWidgetType";
import { FieldPresentationScope, toLabelPlacement, useFieldPresentation } from "../fieldPresentation";

/**
 * @file `AppWidgetDisplay`: the display widget of an app-provided widget type. It loads the widget
 * bundle from its app, renders it inside the host's label (`FieldDisplayLabel`), and
 * falls back to the field's default display widget with a notice saying why when the app cannot
 * serve it. The type record's label-placement default applies here, because it is known only once
 * the record loads (re-provided as the field's resolved placement through `FieldPresentationScope`).
 * A fallback that takes over after a failed load renders inside the host's label, so it draws none
 * of its own (no doubled label).
 * For a list the fallback is the list default of its items' type, the widget the list shows when none
 * is configured.
 */

type Props = IFieldsDisplayWidgetProps<unknown>;
type Loader = <P>(url: string, exportName?: string) => Promise<LoadedAppWidget<P>>;

function toLoadError(error: unknown): AppWidgetLoadError {
    return error instanceof AppWidgetLoadError ? error : new AppWidgetLoadError("network", String(error), error);
}

/** The instance options every app display type carries (injected into its configuration schema by the api). */
type LabelledWidget = { configuration?: { displayLabel?: DisplayLabelMode; labelPlacement?: unknown } };

/** Whether a value is worth a label in the `*Hide` label modes. */
function hasValue(value: unknown): boolean {
    if (value === undefined || value === null || value === "") return false;
    return !(Array.isArray(value) && value.length === 0);
}

/**
 * Renders the display widget of an app-provided widget type, or the field's default display with
 * a notice when the app cannot serve it. The props reach the loaded component unchanged; the
 * label around it is the host's (`FieldDisplayLabel`, like every core display widget), governed
 * by the instance's `displayLabel`.
 */
export function AppWidgetDisplay(props: Props & { hid: string; loader?: Loader }) {
    const { hid, loader = loadAppWidgetModule, ...widgetProps } = props;
    const { record, loading } = useAppWidgetType(hid);
    // The same widget the field shows with no widget configured: a list gets its items' list default.
    const Fallback = useMemo(() => refineListDisplayWidget(resolveDefaultDisplayWidget(widgetProps.field), widgetProps.field), [widgetProps.field]);
    // The fallback inside the host's FieldDisplayLabel (after a failed load): its own label off.
    const FallbackInLabel = useMemo(() => {
        const Unlabelled = (inner: Props) => {
            const configuration = (inner.widget?.configuration ?? {}) as IValues;
            const unlabelled: IValues = { _hid: "", ...(inner.widget ?? {}), configuration: { ...configuration, displayLabel: "disable" } };
            return <Fallback {...inner} widget={unlabelled} />;
        };
        return Unlabelled;
    }, [Fallback]);
    const source = record?.source;
    // Keyed by url so an error for a previous source never shows for the current one.
    const [loadError, setLoadError] = useState<{ url: string; error: AppWidgetLoadError } | null>(null);

    // FieldDisplay resolved the placement without the type record (an app component has no static,
    // so it counted as `inherit`): its value is the instance setting, or else the container proposal
    // (or the system default). A concrete type default beats the proposal but neither an instance
    // setting.
    const { labelPlacement: fieldPlacement } = useFieldPresentation();
    const instancePlacement = toLabelPlacement((widgetProps.widget as LabelledWidget | undefined)?.configuration?.labelPlacement);
    const typePlacement = record?.labelPlacement;
    const labelPlacement = instancePlacement || !typePlacement || typePlacement === "inherit"
        ? fieldPlacement
        : resolveLabelPlacement({ type: typePlacement, proposal: fieldPlacement });

    const Lazy = useMemo(() => {
        if (!source?.url || !source.available) {
            return null;
        }
        const url = source.url;
        return React.lazy(() => loader<Props>(url, source.export ?? "default")
            .then((loaded) => ({ default: loaded.Component }))
            .catch((error: unknown) => {
                setLoadError({ url, error: toLoadError(error) });
                return { default: FallbackInLabel };
            }));
    }, [source?.url, source?.export, source?.available, loader, FallbackInLabel]);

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
            {/* Refines the resolved placement of the field FieldDisplay already scoped; no nested field. */}
            <FieldPresentationScope labelPlacement={labelPlacement} keepLabelProposal>
                <FieldDisplayLabel field={widgetProps.field} hasValue={hasValue(widgetProps.value)} mode={resolveDisplayLabel(widgetProps.widget as LabelledWidget | undefined, widgetProps.display)}>
                    <Suspense fallback={<Skeleton variant="text" />}>
                        <Lazy {...widgetProps} />
                    </Suspense>
                </FieldDisplayLabel>
            </FieldPresentationScope>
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
