import { useQuery } from "@tanstack/react-query";
import { Box } from "@mui/material";
import { AdminCard, KpiStat } from "./AdminCard";
import { useT } from "../../../components/translation/Translation";

interface ICount { length: number }

const TENANTS_MENU = "Menu.69f0e00100000000000000e1";
const USERS_MENU = "Menu.611bbe7081f74a458fd2deaa";
const BUNDLES_MENU = "Menu.6130bb9bf88181cba45f984a";

const Q = { staleTime: 60_000, retry: false as const, refetchOnWindowFocus: false } as const;

/**
 * "Installation at a glance" — the structural KPIs of this herp instance as
 * counts with a cross-link into the matching management area (no embedded
 * lists). Counts come from the list endpoints' `length` (total, not the page).
 */
export default function AdminInstallationCard() {
    const t = useT();
    const tenants = useQuery<ICount>(["/content/system/tenants"], Q);
    const users = useQuery<ICount>(["/content/system/users"], Q);
    const devices = useQuery<ICount>(["/content/system/userDevicesLoggedIn"], Q);
    const bundles = useQuery<ICount>(["/bundles"], Q);
    const entities = useQuery<ICount>(["/entities"], Q);

    return (
        <AdminCard title={t("Installation")} icon="insights">
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
                <KpiStat
                    value={tenants.data?.length}
                    label="Tenants"
                    manageHid={TENANTS_MENU}
                    manageLabel="Manage tenants"
                />
                <KpiStat
                    value={users.data?.length}
                    label="Users"
                    sub={devices.data ? t("$count online", { "$count": devices.data.length }) : undefined}
                    manageHid={USERS_MENU}
                    manageLabel="Manage users"
                />
                <KpiStat
                    value={bundles.data?.length}
                    label="Bundles"
                    sub={entities.data ? t("$count entities", { "$count": entities.data.length }) : undefined}
                    manageHid={BUNDLES_MENU}
                    manageLabel="Manage structure"
                />
            </Box>
        </AdminCard>
    );
}
