import type { DisplayLabelMode, IFieldAsset, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from "herp-types";
import { useState } from "react";
import { getHid } from "../../../../utils/helper";
import { FieldDisplayLabel, resolveDisplayLabel } from "../FieldDisplayLabel";
import AssetThumb from "../../../assets/AssetThumb";
import { tileSizePx } from "../../../assets/assetUtils";
import AssetViewer from "../../../assets/AssetViewer";
import AssetClickArea from "./AssetClickArea";

type AssetValue = string | IValues | null | undefined;

interface IFieldAssetDefaultWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    /** Tile size (s/m/l/xl) from the widget configuration. */
    size?: string;
    /** Only the preview tile, without the file name under it. */
    hideFilename?: boolean;
}

/**
 * @file Default display widget for the (single-value) `asset` field type: preview
 * thumb with click-through to the viewer (internal kind or embedded app,
 * resolved by AssetViewer), the file name under it unless `hideFilename` is
 * set. Clicks stay with the picture, also in a list row. Lists render via
 * `FieldMultipleAssetDefault`.
 */
function FieldAssetDefault(props: IFieldsDisplayWidgetProps<AssetValue, IFieldAsset, IFieldWidget<IFieldAssetDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const [viewerOpen, setViewerOpen] = useState(false);

    const hid = getHid(value);
    const labelMode = resolveDisplayLabel(widget, display);
    const size = tileSizePx(widget?.configuration?.size);

    return <FieldDisplayLabel field={field} hasValue={!!hid} mode={labelMode}>
        <AssetClickArea>
            {hid && (
                <AssetThumb
                    asset={typeof value === "object" && value ? value : hid}
                    size={size}
                    showFilename={widget?.configuration?.hideFilename !== true}
                    onClick={() => setViewerOpen(true)}
                />
            )}
            {viewerOpen && hid && (
                <AssetViewer asset={typeof value === "object" && value ? value : hid} open={viewerOpen} onClose={() => setViewerOpen(false)} />
            )}
        </AssetClickArea>
    </FieldDisplayLabel>;
}

export default FieldAssetDefault;
