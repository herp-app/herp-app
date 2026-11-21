import type { IValues } from "herp-types";
import type { CSSProperties } from "react";
import { useState } from "react";
import { Icon, Text, Tooltip } from "herp-ui";
import useConfiguration from "../../utils/useConfiguration";
import { getHid } from "../../utils/helper";
import { assetPreviewUrl, extensionOf, fileTypeColor } from "./assetUtils";
import styles from "./AssetThumb.module.css";

/**
 * @file The preview tile of an asset on herp-ui parts: the preview image (or a file icon until one
 * exists) in a square framed tile, the file-type flag on its top-right corner coloured by type family,
 * optionally the filename below, the filename as a tooltip.
 */

export interface AssetThumbProps {
    /** Asset hid string or a populated asset record. */
    asset: string | IValues;
    /** Edge length of the square thumb (px). */
    size?: number;
    showFilename?: boolean;
    onClick?: () => void;
}

/**
 * Preview thumbnail of an Asset: the preview image when the endpoint serves
 * one (stored thumbnail, or the original for image assets), a file-type icon
 * until then. The file-type flag on the top-right corner shows the extension,
 * color-coded by type family — so every tile is identifiable even without a
 * rendered preview.
 */
function AssetThumb({ asset, size = 80, showFilename = true, onClick }: AssetThumbProps) {
    const hid = getHid(asset);
    const [previewFailed, setPreviewFailed] = useState(false);

    // Populated records already carry the filename; bare hids need a lookup.
    const populated = typeof asset === "object" ? asset : undefined;
    const { data: fetched } = useConfiguration<IValues>(
        !populated && hid ? `/content/system/assets/${hid}` : undefined,
        { staleTime: 1000 * 60 * 5 },
    );
    const record = populated ?? fetched;
    const filename = String(record?.filename ?? "");
    const extension = extensionOf(filename);

    const thumb = previewFailed || !hid
        ? <Icon name="insert_drive_file" size="lg" className={styles.fileIcon} />
        : <img
            src={assetPreviewUrl(hid)}
            alt={filename}
            className={styles.image}
            onError={() => setPreviewFailed(true)}
        />;

    // Size and type colour are per tile; the CSS reads them as custom properties.
    const tileStyle = { "--thumb-size": `${size}px`, "--thumb-flag": extension ? fileTypeColor(extension) : undefined } as CSSProperties;

    return (
        <Tooltip title={filename}>
            <span className={styles.root} style={tileStyle} data-clickable={onClick ? "" : undefined} onClick={onClick}>
                <span className={styles.tile}>
                    <span className={styles.frame}>{thumb}</span>
                    {/* File-type flag: overlaps the tile border top-right, coloured by type family. */}
                    {extension && <span className={styles.flag}>{extension}</span>}
                </span>
                {showFilename && (
                    <Text variant="caption" noWrap className={styles.filename}>{filename}</Text>
                )}
            </span>
        </Tooltip>
    );
}

export default AssetThumb;
