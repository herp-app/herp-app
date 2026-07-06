import type { IFilter, ISchema, IView } from 'herp-types';
import type { ViewColumnComponent } from "../../../components/views/table/viewColumnComponents";
import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import { ViewProvider } from '../../../components/views/ViewContext';
import View from '../../../components/views/View';
import { useEffect, useMemo, useState } from 'react';
import { getCardListViewConfigFromSchema, getTableViewConfigFromSchema } from '../../../components/views/ViewUtils';
import useConfiguration from "../../../utils/useConfiguration";
import { getAdminMenu } from "../adminMenuItems";
import ServiceHealthIndicator from "./ServiceHealthIndicator";
import { ToggleButton, ToggleButtonGroup } from "@mui/material";
import TableRowsIcon from "@mui/icons-material/TableRows";
import GridViewIcon from "@mui/icons-material/GridView";
import { useT } from "../../../components/translation/Translation";


type Props = {

}

type ServicesViewMode = "table" | "cardList";

// The fields shown in both views — the card list mirrors the table's data
// columns. (The synthetic "health" status indicator is table-only, since a
// card renders its content through a Display and can't host an arbitrary
// probe component.)
const SERVICE_COLUMNS = ["label", "description", "bundle", "installed", "version"];

// Leftmost synthetic column — the microservice entity has no "health"
// field, so this rides the generic ViewTable columnComponents mechanism
// rather than a real column. Each cell probes the row's service on mount.
const serviceColumnComponents: ViewColumnComponent[] = [
    {
        id: "health",
        header: "Status",
        position: "start",
        component: ({ row }) => <ServiceHealthIndicator serviceId={row._hid.toString()} compact />,
    },
];

const ServicesTableView = (props: Props) => {
    const t = useT();
    const [viewMode, setViewMode] = useState<ServicesViewMode>("table");
    const [configuration, setConfiguration] = useState<IView>();
    const {data: schema} = useConfiguration<{schema: ISchema, filterSchema: IFilter}>("/services/schema");

    useEffect(() => {
        if (!schema) return;

        if (viewMode === "cardList") {
            // Same info as the table, rendered as a 4-column grid of cards.
            const cardConfig = getCardListViewConfigFromSchema("microservice", schema.schema, {
                columnsByName: SERVICE_COLUMNS,
                columnsCount: 4,
            });
            cardConfig.filterSchema = {...schema.filterSchema};
            cardConfig._hid = "admin.microserviceCards";
            cardConfig.viewType.cardList.itemActions = [
                getAdminMenu("serviceManage"),
            ];
            setConfiguration(cardConfig);
            return;
        }

        const newConfig = getTableViewConfigFromSchema("microservice", schema.schema, {columnsByName: SERVICE_COLUMNS});
        newConfig.filterSchema = {...schema.filterSchema};
        newConfig.viewType.table.rowActions = [
            getAdminMenu("serviceManage"),
        ];

        setConfiguration(newConfig);
    }, [schema, viewMode]);

    const modeToggle = useMemo(() => (
        <ToggleButtonGroup
            size="small"
            exclusive
            value={viewMode}
            onChange={(_e, next: ServicesViewMode | null) => { if (next) setViewMode(next); }}
        >
            <ToggleButton value="table" aria-label={t("Table")}>
                <TableRowsIcon fontSize="small" />
            </ToggleButton>
            <ToggleButton value="cardList" aria-label={t("Card list")}>
                <GridViewIcon fontSize="small" />
            </ToggleButton>
        </ToggleButtonGroup>
    ), [viewMode, t]);


    return <Section>
        <SectionHeader
            title="Microservices"
            subtitle="All registered microservices connected to the system"
            actions={modeToggle}
        />
        <SectionContent>
                {configuration && <ViewProvider
                    key={viewMode}
                    configuration={configuration}
                    requestPath={`services`}
                >
                    <View
                        view={configuration}
                        columnComponents={viewMode === "table" ? serviceColumnComponents : undefined}
                    />
                </ViewProvider>}
        </SectionContent>

    </Section>;

}

export default ServicesTableView;
