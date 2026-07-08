import { useState } from "react";
import { Box } from "@mui/material";
import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import SidebarRight from "../../../ui/SidebarRight";
import AssetBrowser from "../../../components/assets/AssetBrowser";
import AssetDetailSidebar from "../../../components/assets/AssetDetailSidebar";
import { getHid } from "../../../utils/helper";
import type { IValues } from "herp-types";

/**
 * Admin section "Assets" — the asset browser in manage mode (upload, filter,
 * browse) with the drag-resizable section sidebar hosting the asset detail
 * (meta Display, usages, download/replace/delete). AssetTypes themselves are
 * administered via yml/system configurations, not here.
 */
export default function AssetsSection() {
    const [activeAsset, setActiveAsset] = useState<string | undefined>(undefined);
    const [listVersion, setListVersion] = useState(0);

    return <Section>
        <SectionHeader title="Assets" subtitle="Browse, upload and manage stored files" />
        <SectionContent>
            <SidebarRight
                id="adminAssets"
                open={!!activeAsset}
                sidebar={activeAsset
                    ? <AssetDetailSidebar
                        assetHid={activeAsset}
                        onClose={() => setActiveAsset(undefined)}
                        onDeleted={() => setListVersion((version) => version + 1)}
                        onChanged={() => setListVersion((version) => version + 1)}
                    />
                    : <Box />}
            >
                <Box sx={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
                    <AssetBrowser
                        key={listVersion}
                        mode="manage"
                        activeAssetHid={activeAsset}
                        onOpenAsset={(asset: IValues) => setActiveAsset(getHid(asset))}
                    />
                </Box>
            </SidebarRight>
        </SectionContent>
    </Section>;
}
