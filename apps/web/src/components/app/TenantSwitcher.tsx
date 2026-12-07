import type { IValues } from "herp-types";
import { useEffect, useState } from "react";
import { Avatar, Button, Icon, ListItemIcon, ListItemText, Menu, MenuItem } from "herp-ui";
import { useAtomValue, useSetAtom } from "jotai";
import { selectedTenantAtom, setSelectedTenantAtom } from "../../app/AppContext";
import { TENANT_LIST_PATH } from "../../utils/tenants";
import useContent from "../../utils/useContent";
import { getHid } from "../../utils/helper";
import { assetPreviewUrl } from "../assets/assetUtils";
import { useT } from "../translation/Translation";
import styles from "./TenantSwitcher.module.css";

/**
 * @file The tenant switcher in the app bar on herp-ui (Button, Menu, Avatar): the current tenant's
 * name as a small line under the hERP wordmark, the tenants with their logos in a menu with the
 * current one selected. Keeps the
 * selection on an available tenant (the first one when none or a gone one is selected). It shares
 * the tenant list with the display zone (TENANT_LIST_PATH).
 */

interface ITenant extends IValues {
    name: string;
    title: string;
    /** Asset reference (Image AssetType): a hid string or the populated record. */
    logo?: string | IValues;
}

/** Square tenant logo, falling back to the generic business icon. */
function TenantLogo({ tenant }: { tenant?: ITenant }) {
    const hid = getHid(tenant?.logo);
    return (
        <Avatar size="small" variant="rounded" src={hid ? assetPreviewUrl(hid) : undefined} alt="">
            <Icon name="business" size="sm" />
        </Avatar>
    );
}

export default function TenantSwitcher() {
    const t = useT();
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
    const tenant = useAtomValue(selectedTenantAtom);
    const setTenant = useSetAtom(setSelectedTenantAtom);
    // The tenants entity itself isn't tenant-scoped on the backend, so /content/system/tenants
    // returns the full list regardless of which tenant header is sent. Same key as the display zone.
    const { data: tenants } = useContent<ITenant>(TENANT_LIST_PATH);

    // Select the first tenant when none is selected — OR when the persisted selection no longer
    // matches an available tenant (e.g. a re-install created a new tenant while localStorage still
    // held the old hid), which would otherwise leave the picker showing an empty, out-of-range
    // value and scope content fetches to a tenant that no longer exists.
    useEffect(() => {
        if (!tenants?.data || tenants.data.length === 0) return;
        const available = tenants.data.map(item => getHid(item));
        if (!tenant || !available.includes(tenant)) {
            setTenant(available[0]);
        }
    }, [tenant, tenants, setTenant]);

    if (!tenants?.data || tenants.data.length === 0) return null;

    const current = tenants.data.find(t => getHid(t) === tenant);
    const name = current ? (current.title || current.name) : t("Tenant");

    return (
        <>
            <Button
                color="inherit"
                size="small"
                className={styles.trigger}
                endIcon={<Icon name="arrow_drop_down" size="sm" />}
                aria-haspopup="menu"
                aria-label={`${t("Tenant")}: ${name}`}
                onClick={(event) => setAnchorEl(event.currentTarget)}
            >
                <span className={styles.name}>{name}</span>
            </Button>
            <Menu open={anchorEl !== null} anchorEl={anchorEl} onClose={() => setAnchorEl(null)} aria-label={t("Tenant")}>
                {tenants.data.map(item => (
                    <MenuItem key={getHid(item)} selected={getHid(item) === tenant} onClick={() => setTenant(getHid(item) || undefined)}>
                        <ListItemIcon><TenantLogo tenant={item} /></ListItemIcon>
                        <ListItemText>{item.title || item.name}</ListItemText>
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
}
