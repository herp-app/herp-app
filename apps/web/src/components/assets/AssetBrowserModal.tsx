import { useState } from "react";
import { Box } from "@mui/material";
import { Modal } from "../../app/modal/Modal";
import { useT } from "../translation/Translation";
import AssetBrowser from "./AssetBrowser";

export interface AssetBrowserModalProps {
    open: boolean;
    /** Restrict pickable assets to these AssetType hids (default: all). */
    assetTypes?: string[];
    multiple?: boolean;
    /** Pre-selected asset hids (e.g. the field's current value). */
    initialSelection?: string[];
    /** Apply — the chosen asset hids (selection order not guaranteed). */
    onApply: (hids: string[]) => void;
    onClose: () => void;
}

/**
 * The asset picker: AssetBrowser in select mode inside the global modal.
 * Used by the input widgets ("link existing asset") and reusable anywhere
 * an asset choice is needed.
 */
function AssetBrowserModal({ open, assetTypes, multiple = false, initialSelection = [], onApply, onClose }: AssetBrowserModalProps) {
    const t = useT();
    const [selected, setSelected] = useState<string[]>(initialSelection);

    return (
        <Modal
            open={open}
            label={t("Select asset")}
            size="xl"
            applyLabel={multiple ? t("Link selection") : t("Link asset")}
            onApply={() => {
                onApply(selected);
                onClose();
            }}
            onClose={onClose}
        >
            <Box sx={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, p: 1.5 }}>
                <AssetBrowser
                    mode="select"
                    assetTypes={assetTypes}
                    multiple={multiple}
                    selected={selected}
                    onSelectionChange={setSelected}
                />
            </Box>
        </Modal>
    );
}

export default AssetBrowserModal;
