import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * The built-in Image type, as the hid a typed field needs at construction time — the user avatar and
 * the service icon are both slots of it, and they hold the very same asset.
 */
export const IMAGE_ASSET_TYPE = "AssetType.6b0000000000000000000120";

/**
 * Built-in AssetTypes shipped with every installation: the two common file
 * purposes (Image, Document) so uploads work out of the box without any
 * authoring. Both can be overridden/extended by placing a yml configuration
 * carrying the SAME `_hid` in the configurations folder (AssetTypeService
 * merges configs over system types by hid) — e.g. to narrow extensions, add
 * meta fields or bind a previewService.
 */
export default function assetTypeSystemConfiguration() {

    const sysConf = SystemConfigurationService.getInstance();

    sysConf.setConfiguration({
        configuration: {
            _hid: IMAGE_ASSET_TYPE,
            type: "assetType",
            bundle: SYSTEM_BUNDLE,
            name: "image",
            label: "Image",
            description: "Pictures for direct display in the browser.",
            allowed: {
                extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg"],
            },
            viewer: {
                internal: { kind: "image" },
            },
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
        ],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "AssetType.6b0000000000000000000121",
            type: "assetType",
            bundle: SYSTEM_BUNDLE,
            name: "document",
            label: "Document",
            description: "Common office and text documents.",
            allowed: {
                extensions: ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "csv"],
            },
            // No pinned internal viewer — the viewer kind is inferred per
            // file (pdf/text render inline, office types offer download).
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
        ],
    });
}
