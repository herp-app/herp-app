import type { Hid } from "./hid/index.js";
import type { HerpId, IValues } from "./general.js";
import type { ISchema } from "./ISchema.js";

/**
 * @file The asset type contract: the purpose of a file. It sets which files an upload accepts, which
 * metadata fields an asset carries, how it is viewed and how many versions are kept.
 */

/**
 * Upload gate of an AssetType — enforced on `POST /assets` and later on
 * WebDAV `PUT`.
 */
export interface IAssetTypeAllowed {
    /** Accepted file extensions, lowercase, without the dot (e.g. ["pdf", "eps"]). */
    extensions: string[];
    /** Optional additional mime-type allowlist. */
    mimeTypes?: string[];
}

/** Shipped React viewer component, selected by kind. */
export interface IAssetViewerInternal {
    kind: "image" | "pdf" | "text" | "audio" | "video";
}

/**
 * Viewer/editor served by an app, rendered in an iframe through the
 * ingress proxy (`/apps/{name}/ui…`) — the `layoutEmbedded` mechanism.
 */
export interface IAssetViewerEmbedded {
    app: Hid<"App">;
    viewEndpoint: string;
    /** Absent ⇒ view-only (e.g. an STL viewer without editing). */
    editEndpoint?: string;
}

/**
 * Version retention policy of an AssetType. Byte-replaces create versions
 * whose blobs are retained by the GC — this caps that growth:
 * - `full`: keep every version (legally relevant files).
 * - `lastN` (default): keep the newest `keep` versions (default 10);
 *   `maxAgeDays` prunes older ones regardless of count.
 * - `none`: no version retention at all.
 * `squashWindowMinutes` (default 10): consecutive byte-replaces by the SAME
 * user within the window replace the previous version instead of appending
 * (one editing session = one version, not one per autosave).
 */
export interface IAssetTypeVersioning {
    mode?: "full" | "lastN" | "none";
    keep?: number;
    maxAgeDays?: number;
    squashWindowMinutes?: number;
}

/** Viewer binding of an AssetType — internal kind or embedded app. */
export interface IAssetViewer {
    internal?: IAssetViewerInternal;
    embedded?: IAssetViewerEmbedded;
}

/**
 * An AssetType defines the *purpose* of a file (print file, website image,
 * GPX track …): which extensions it accepts, which author-defined metadata
 * fields an Asset of this type carries, and how it is viewed. Persisted as a
 * yml configuration (like View/Form/Entity); instances are {@link IAsset}
 * content records.
 */
export interface IAssetType extends IValues {
    _hid: HerpId;
    type: "assetType";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    allowed: IAssetTypeAllowed;
    /** Author-defined metadata fields — same shape the entity designer
     *  produces, so they get normal widgets and validation. */
    fields?: ISchema;
    viewer?: IAssetViewer;
    /** App that generates the preview image for Assets of this type. */
    previewApp?: {
        app: Hid<"App">;
        endpoint: string;
    };
    constraints?: {
        maxBytes?: number;
    };
    /** Version retention + squash policy (default: lastN 10 / squash 10min). */
    versioning?: IAssetTypeVersioning;
}
