import type { DisplayLabelMode, IFieldMultiple, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from "herp-types";
import { useState } from "react";
import { getHid } from "../../../../utils/helper";
import { FieldDisplayLabel, resolveDisplayLabel } from "../FieldDisplayLabel";
import AssetThumb from "../../../assets/AssetThumb";
import AssetViewer from "../../../assets/AssetViewer";
import AssetClickArea from "./AssetClickArea";
import { tileSizePx } from "../../../assets/assetUtils";
import styles from "./FieldAssetDisplays.module.css";

interface IFieldMultipleAssetDefaultWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    /** Tile size (s/m/l/xl) from the widget configuration. */
    size?: string;
}

/**
 * @file Combined display widget for `FieldMultiple` with `items: asset` — a
 * wrapping thumbnail gallery with click-through to the asset viewer; clicks
 * stay with the pictures, also in a list row.
 */
function FieldMultipleAssetDefault(props: IFieldsDisplayWidgetProps<Array<string | IValues> | null | undefined, IFieldMultiple, IFieldWidget<IFieldMultipleAssetDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const [viewer, setViewer] = useState<string | IValues | undefined>(undefined);

    const items = (value ?? []).filter((item) => !!getHid(item));
    const labelMode = resolveDisplayLabel(widget, display);
    const size = tileSizePx(widget?.configuration?.size);

    return <FieldDisplayLabel field={field} hasValue={items.length > 0} mode={labelMode}>
        <AssetClickArea>
            <div className={styles.gallery}>
                {items.map((item, index) => (
                    <AssetThumb key={`${getHid(item)}-${index}`} asset={item} size={size} onClick={() => setViewer(item)} />
                ))}
            </div>
            {viewer && (
                <AssetViewer asset={viewer} open={!!viewer} onClose={() => setViewer(undefined)} />
            )}
        </AssetClickArea>
    </FieldDisplayLabel>;
}

export default FieldMultipleAssetDefault;
