import type { IValues } from "herp-types";
import { useEffect } from "react";
import { Box, MenuItem, Select } from "@mui/material";
import BusinessIcon from "@mui/icons-material/Business";
import { useAtomValue, useSetAtom } from "jotai";
import { selectedTenantAtom, setSelectedTenantAtom } from "../../app/AppContext";
import useContent from "../../utils/useContent";
import { getHid } from "../../utils/helper";

interface ITenant extends IValues {
    name: string;
    title: string;
}

export default function TenantSwitcher() {
    const tenant = useAtomValue(selectedTenantAtom);
    const setTenant = useSetAtom(setSelectedTenantAtom);
    // The tenants entity itself isn't tenant-scoped on the backend, so /content/system/tenants
    // returns the full list regardless of which tenant header is sent.
    const { data: tenants } = useContent<ITenant>("/content/system/tenants");

    // Auto-select the first tenant for fresh users so content fetches succeed immediately.
    useEffect(() => {
        if (!tenant && tenants?.data && tenants.data.length > 0) {
            setTenant(getHid(tenants.data[0]));
        }
    }, [tenant, tenants, setTenant]);

    if (!tenants?.data || tenants.data.length === 0) return null;

    return (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            <BusinessIcon fontSize="small" sx={{ color: "text.secondary" }} />
            <Select
                size="small"
                variant="standard"
                value={tenant ?? ""}
                onChange={(e) => setTenant(e.target.value || undefined)}
                sx={{ minWidth: 120, color: "inherit", "& .MuiSelect-icon": { color: "inherit" } }}
            >
                {tenants.data.map(t => (
                    <MenuItem key={getHid(t)} value={getHid(t)}>
                        {t.title || t.name}
                    </MenuItem>
                ))}
            </Select>
        </Box>
    );
}
