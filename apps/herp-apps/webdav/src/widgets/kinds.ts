import type { MountNodeKind } from "../mounts/mountTree.js";

/**
 * @file How the folder editor names and marks each node kind: a short label for the tree and the
 * add menu (English text ids, translated where they are shown) and a Material Icons ligature.
 */

export interface IKindInfo {
    label: string;
    icon: string;
}

export const KIND_INFO: Record<MountNodeKind, IKindInfo> = {
    static: { label: "Folder", icon: "folder" },
    entity: { label: "Records of an entity", icon: "table_rows" },
    reference: { label: "Referenced records", icon: "link" },
    items: { label: "Embedded items", icon: "segment" },
    asset: { label: "Files of a field", icon: "attach_file" },
    dynamicAssets: { label: "Files of dynamic values", icon: "dynamic_feed" },
    loop: { label: "Loop over a list", icon: "repeat" },
};
