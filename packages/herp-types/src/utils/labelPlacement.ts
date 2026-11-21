import { DEFAULT_LABEL_PLACEMENT } from "../IFields.js";
import type { LabelPlacement, WidgetLabelPlacement } from "../IFields.js";

/**
 * @file The one label-placement resolver (S4): explicit widget instance setting, then the widget
 * type default (unless `inherit`), then the nearest container proposal (placement, slot, host),
 * then the system default `DEFAULT_LABEL_PLACEMENT`. Pure, shared by the web renderers and tests.
 */

export interface ResolveLabelPlacementArgs {
    /** The widget instance's explicit `configuration.labelPlacement`. */
    instance?: LabelPlacement | null;
    /** The widget type's default; `inherit` defers to the container. */
    type?: WidgetLabelPlacement | null;
    /** The nearest container proposal (placement mapping > slot > host default). */
    proposal?: LabelPlacement | null;
}

/** Resolves a field's label placement (S4): explicit instance setting > widget type default
 *  (unless inherit) > nearest container proposal > DEFAULT_LABEL_PLACEMENT. */
export function resolveLabelPlacement(args: ResolveLabelPlacementArgs): LabelPlacement {
    const typeDefault = args.type && args.type !== "inherit" ? args.type : undefined;
    return args.instance ?? typeDefault ?? args.proposal ?? DEFAULT_LABEL_PLACEMENT;
}
