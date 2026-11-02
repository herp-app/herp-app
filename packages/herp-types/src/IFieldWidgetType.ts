import type { ISchema } from "./ISchema.js";
import type { IValues } from "./general.js";
import type { WidgetLabelPlacement } from "./IFields.js";

/**
 * @file Shared widget-type contracts: the registry record `GET /api/fieldWidgets/types` serves
 * (incl. the type's label-placement default and own-empty-state flag) and an app widget's source.
 */

/**
 * Where an app-provided widget's code comes from, as authored in the `fieldWidgetType` yml.
 *
 * `app` references the App record; `entry` is the bundle path relative to the app's UI root, so
 * the core serves it as `/apps/<safeName>/ui/<entry>` through the app proxy. `export` names the
 * module export holding the component (`default` when omitted). Core widget types have no source.
 */
export interface IFieldWidgetTypeSource {
    app: string;
    entry: string;
    export?: string;
}

/** The source as the api serves it: the url the web loads and whether the app can serve it now. */
export interface IFieldWidgetTypeResolvedSource extends IFieldWidgetTypeSource {
    url: string;
    available: boolean;
}

/**
 * A widget type as `GET /api/fieldWidgets/types(/:id)` returns it — the shape the web's widget
 * chooser, the runtime loader and the widget SDK share.
 */
export interface IFieldWidgetTypeRecord extends IValues {
    _hid: string;
    type: "fieldWidgetType";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    widgetType: "input" | "display";
    forFieldsOf: string;
    configurationSchema?: ISchema;
    exampleConfiguration?: IValues;
    multiple?: boolean;
    systemOnly?: boolean;
    source?: IFieldWidgetTypeResolvedSource;
    /**
     * The frame the web draws around an app-provided input widget: `card` (label, description and
     * a card, the document look), `fieldset` (the outlined fieldset of composite inputs) or
     * `none`. Unset: `card` for document fields, else `fieldset`. An instance may override it
     * with `configuration.frame`.
     */
    frame?: WidgetFrame;
    /**
     * The type's label-placement default. `inherit` (or unset) takes the container's proposal;
     * `top`/`left` win over it. An instance may override it with `configuration.labelPlacement`.
     */
    labelPlacement?: WidgetLabelPlacement;
    /**
     * The widget draws its own empty state (e.g. a next step), so a display hiding empty fields
     * never hides it.
     */
    ownEmptyState?: boolean;
}

export type WidgetFrame = "card" | "fieldset" | "none";
