import type { IValues } from "herp-types";
import { useEffect } from "react";
import { Avatar, Box, MenuItem, Select } from "@mui/material";
import BusinessIcon from "@mui/icons-material/Business";
import { useAtomValue, useSetAtom } from "jotai";
import { selectedTenantAtom, setSelectedTenantAtom } from "../../app/AppContext";
import useContent from "../../utils/useContent";
import { getHid } from "../../utils/helper";
import { assetPreviewUrl } from "../assets/assetUtils";

interface ITenant extends IValues {
    name: string;
    title: string;
    /** Asset reference (Image AssetType): a hid string or the populated record. */
    logo?: string | IValues;
}

/** Square tenant logo, falling back to the generic business icon. */
function TenantLogo({ tenant, size = 22 }: { tenant?: ITenant; size?: number }) {
    const hid = getHid(tenant?.logo);
    return (
        <Avatar
            variant="rounded"
            src={hid ? assetPreviewUrl(hid) : undefined}
            sx={{
                width: size,
                height: size,
                bgcolor: "transparent",
                color: "text.secondary",
                "& img": { objectFit: "contain" },
            }}
        >
            <BusinessIcon fontSize="small" />
        </Avatar>
    );
}

export default function TenantSwitcher() {
    const tenant = useAtomValue(selectedTenantAtom);
    const setTenant = useSetAtom(setSelectedTenantAtom);
    // The tenants entity itself isn't tenant-scoped on the backend, so /content/system/tenants
    // returns the full list regardless of which tenant header is sent.
    const { data: tenants } = useContent<ITenant>("/content/system/tenants");

    // Select the first tenant when none is selected — OR when the persisted selection no longer
    // matches an available tenant (e.g. a re-install created a new tenant while localStorage still
    // held the old hid), which would otherwise leave the picker showing an empty, out-of-range
    // value and scope content fetches to a tenant that no longer exists.
    useEffect(() => {
        if (!tenants?.data || tenants.data.length === 0) return;
        const available = tenants.data.map(t => getHid(t));
        if (!tenant || !available.includes(tenant)) {
            setTenant(available[0]);
        }
    }, [tenant, tenants, setTenant]);

    if (!tenants?.data || tenants.data.length === 0) return null;

    return (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            <Select
                size="small"
                variant="standard"
                value={tenant ?? ""}
                onChange={(e) => setTenant(e.target.value || undefined)}
                sx={{ minWidth: 120, color: "inherit", "& .MuiSelect-icon": { color: "inherit" } }}
            >
                {tenants.data.map(t => (
                    <MenuItem key={getHid(t)} value={getHid(t)}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                            <TenantLogo tenant={t} size={20} />
                            {t.title || t.name}
                        </Box>
                    </MenuItem>
                ))}
            </Select>
        </Box>
    );
}
