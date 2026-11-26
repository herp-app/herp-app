import { useEffect } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { userAtom } from "../../components/user/UserContext";
import type { ITenantTimeZone } from "../../utils/displayTimeZone";
import { tenantTimeZonesAtom } from "../../utils/displayTimeZone";
import { QUIET_FORBIDDEN } from "../../utils/quietStatuses";
import { TENANT_LIST_PATH } from "../../utils/tenants";
import useContent from "../../utils/useContent";

/**
 * @file Loads the tenant list for the display zone and writes it into tenantTimeZonesAtom. It is
 * mounted once in the Initializer, so desktop and mobile share it, and it is the only place that
 * asks for the tenant list for the zone. displayTimeZoneAtom picks the zone from the user and this
 * list by itself. The list is only asked for while a user is signed in.
 */

export default function DisplayTimeZonePublisher() {
    const user = useAtomValue(userAtom);
    const setTenants = useSetAtom(tenantTimeZonesAtom);

    // No path while signed out, so the query stays off and gives no data.
    // A role without read on tenants gets a quiet 403 and the zone falls back.
    const { data } = useContent<ITenantTimeZone>(user._hid ? TENANT_LIST_PATH : undefined, undefined, QUIET_FORBIDDEN);
    const tenants = data?.data;

    useEffect(() => {
        setTenants(tenants);
    }, [tenants, setTenants]);

    return null;
}
