import type { DisplayLabelMode, IFieldAsset, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from "herp-types";
import { useState } from "react";
import { getHid } from "../../../../utils/helper";
import { FieldDisplayLabel, resolveDisplayLabel } from "../FieldDisplayLabel";
import AssetThumb from "../../../assets/AssetThumb";
import { tileSizePx } from "../../../assets/assetUtils";
import AssetViewer from "../../../assets/AssetViewer";

type AssetValue = string | IValues | null | undefined;

interface IFieldAssetDefaultWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    /** Tile size (s/m/l/xl) from the widget configuration. */
    size?: string;
}

/**
 * Default display widget for the (single-value) `asset` field type: preview
 * thumb with click-through to the viewer (internal kind or embedded service,
 * resolved by AssetViewer). Lists render via `FieldMultipleAssetDefault`.
 */
function FieldAssetDefault(props: IFieldsDisplayWidgetProps<AssetValue, IFieldAsset, IFieldWidget<IFieldAssetDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const [viewerOpen, setViewerOpen] = useState(false);

    const hid = getHid(value);
    const labelMode = resolveDisplayLabel(widget, display);
    const size = tileSizePx(widget?.configuration?.size);

    return <FieldDisplayLabel field={field} hasValue={!!hid} mode={labelMode}>
        {hid && (
            <AssetThumb
                asset={typeof value === "object" && value ? value : hid}
                size={size}
                onClick={() => setViewerOpen(true)}
            />
        )}
        {viewerOpen && hid && (
            <AssetViewer asset={typeof value === "object" && value ? value : hid} open={viewerOpen} onClose={() => setViewerOpen(false)} />
        )}
    </FieldDisplayLabel>;
}

export default FieldAssetDefault;
