import type { IAssetBlob, IAssetType, IApp, IValues } from "herp-types";
import { useEffect, useMemo, useState } from "react";
import useConfiguration from "../../utils/useConfiguration";
import useContent from "../../utils/useContent";
import { getHid } from "../../utils/helper";
import { refreshToken } from "../../utils/tokenManager";
import { assetBlobUrl, viewerKindForMime } from "./assetUtils";
import FileViewer from "./FileViewer";

/**
 * @file The viewer of one asset: resolves the asset, its type's viewer binding and the media
 * cookie, and shows the bytes in the shared FileViewer modal.
 */

export interface AssetViewerProps {
    /** Asset hid string or populated record. */
    asset: string | IValues;
    open: boolean;
    onClose: () => void;
}

/**
 * Viewer for one Asset in the global modal. Binding order (per AssetType):
 * 1. `viewer.embedded` — iframe onto the app endpoint through the
 *    ingress proxy (`/apps/{name}/ui…`), the layoutEmbedded mechanism.
 * 2. `viewer.internal.kind` — shipped element for image/pdf/text/audio/video.
 * 3. Fallback — kind inferred from the blob mime type, else a hint.
 */
function AssetViewer({ asset, open, onClose }: AssetViewerProps) {
    const hid = getHid(asset);

    // The blob loads browser-natively (img/video/object/download) via the
    // short-lived x-accessToken cookie — refresh once per open so the cookie
    // window is guaranteed fresh before the content mounts.
    const [tokenReady, setTokenReady] = useState(false);
    useEffect(() => {
        if (!open) {
            setTokenReady(false);
            return;
        }
        void refreshToken().finally(() => setTokenReady(true));
    }, [open]);

    const populated = typeof asset === "object" ? asset : undefined;
    const { data: fetched } = useConfiguration<IValues>(
        open && !populated && hid ? `/content/system/assets/${hid}` : undefined,
    );
    const record = populated ?? fetched;
    const blob = record?.blob as IAssetBlob | undefined;
    const filename = String(record?.filename ?? "");

    const assetTypeHid = record ? getHid(record.assetType) : "";
    const { data: assetType } = useConfiguration<IAssetType>(
        open && assetTypeHid ? `/asset-types/${assetTypeHid}` : undefined,
    );

    // Embedded viewers address the app by NAME in the proxy path; the
    // AssetType stores the app hid — resolve via the registry list.
    const embedded = assetType?.viewer?.embedded;
    const { data: apps } = useContent<IApp>(open && embedded ? "/apps" : undefined);
    const embeddedSrc = useMemo(() => {
        if (!embedded || !hid) return undefined;
        const app = apps?.data?.find((m) => getHid(m) === getHid(embedded.app));
        if (!app) return undefined;
        return `/apps/${app.name}/ui${embedded.viewEndpoint}?asset=${encodeURIComponent(hid)}`;
    }, [embedded, apps, hid]);

    if (!open || !tokenReady) return null;

    return (
        <FileViewer
            open={open}
            onClose={onClose}
            src={hid ? assetBlobUrl(hid) : ""}
            filename={filename}
            label={filename || "Asset"}
            kind={assetType?.viewer?.internal?.kind ?? viewerKindForMime(blob?.mimeType)}
            size={blob?.size}
            embeddedSrc={embeddedSrc}
        />
    );
}

export default AssetViewer;
