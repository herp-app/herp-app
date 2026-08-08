import type { IFilter, ISchema, IValues, IView, LayoutField } from 'herp-types';
import type { ViewColumnComponent } from "../../../components/views/table/viewColumnComponents";
import type { CardSlotComponents } from "../../../components/views/cardList/ViewCardListGrid";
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
import { Box, Chip, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import TableRowsIcon from "@mui/icons-material/TableRows";
import GridViewIcon from "@mui/icons-material/GridView";
import { useT } from "../../../components/translation/Translation";
import ServiceAddManaged from "./ServiceAddManaged";


type Props = {

}

type ServicesViewMode = "table" | "cardList";

// The fields shown in both views — the card list mirrors the table's data
// columns. (The synthetic "health" status indicator is table-only, since a
// card renders its content through a Display and can't host an arbitrary
// probe component.)
const SERVICE_COLUMNS = ["label", "description", "bundle", "installed", "version"];

const fieldHid = (schema: ISchema, name: string): string | undefined => {
    const f = schema[name];
    return f?._hid ? String(f._hid) : undefined;
};

/**
 * A real card layout for a microservice — only the important fields:
 * the service name as a plain title, the description below it, and a
 * two-column meta row with version + installed status. Rendered inline
 * (no persisted Display config) since the whole Services view is built
 * in code; the Display engine still resolves it like any other layout.
 */
function buildMicroserviceCardLayout(schema: ISchema): LayoutField {
    const title = fieldHid(schema, "label");
    const description = fieldHid(schema, "description");
    const version = fieldHid(schema, "version");
    const installed = fieldHid(schema, "installed");

    const slots: Array<Record<string, unknown>> = [];
    // No box framing anywhere on the card, and the identity fields speak for themselves: the
    // label as an h6 heading, the description as plain text — neither needs its field caption.
    if (title) slots.push({
        slotId: "title",
        element: { field: { fieldReference: title } },
        fieldDesign: "none",
        widget: { configuration: { displayLabel: "disable", variant: "h6" } },
    });
    if (description) slots.push({
        slotId: "description",
        element: { field: { fieldReference: description } },
        fieldDesign: "none",
        widget: { configuration: { displayLabel: "disable" } },
    });
    if (version) slots.push({ slotId: "version", element: { field: { fieldReference: version } }, fieldDesign: "none" });
    if (installed) slots.push({ slotId: "status", element: { field: { fieldReference: installed } }, fieldDesign: "none" });

    const layout = {
        _hid: "Layout.microserviceCard",
        type: "layout",
        bundle: "system",
        name: "microserviceCard",
        label: "Microservice Card",
        root: {
            id: "root",
            layout: "stack",
            gap: "sm",
            elements: [
                {
                    // Title row: service name on the left, update badge and the live health lamp
                    // (code-only slot overrides — see the slot components) top-right.
                    region: {
                        id: "titleRow",
                        layout: "grid",
                        columns: [{ span: 8 }, { span: 2 }, { span: 2 }],
                        gap: "sm",
                        elements: [
                            { slot: { id: "title" } },
                            { slot: { id: "update" } },
                            { slot: { id: "health" } },
                        ],
                    },
                },
                { slot: { id: "description" } },
                {
                    region: {
                        id: "meta",
                        layout: "grid",
                        columns: [{ span: 6 }, { span: 6 }],
                        gap: "sm",
                        elements: [
                            { slot: { id: "version" } },
                            { slot: { id: "status" } },
                        ],
                    },
                },
            ],
        },
    };

    return [{ layout, slots }] as unknown as LayoutField;
}

const ServicesTableView = (props: Props) => {
    const t = useT();
    const [viewMode, setViewMode] = useState<ServicesViewMode>("cardList");
    const [refreshKey, setRefreshKey] = useState(0);
    const [configuration, setConfiguration] = useState<IView>();
    const {data: schema} = useConfiguration<{schema: ISchema, filterSchema: IFilter}>("/services/schema");

    // The badge feed: one aggregate answer for the whole list, read-only and server-cached — the
    // actual discovery is the core's hourly sweep (or the manual check in the update wizard).
    const { data: pendingUpdates } = useQuery<{ updates: Array<{ serviceHid: string; version: string }> }>(
        [`/services/updates`],
        { refetchInterval: 120_000, refetchOnWindowFocus: false, retry: false },
    );
    const updateByHid = useMemo(
        () => new Map((pendingUpdates?.updates ?? []).map((entry) => [entry.serviceHid, entry.version])),
        [pendingUpdates],
    );

    // Synthetic columns — the microservice entity has neither a "health" nor an "update" field,
    // so both ride the generic columnComponents mechanism rather than real columns.
    const serviceColumnComponents: ViewColumnComponent[] = useMemo(() => [
        {
            id: "health",
            header: "Status",
            position: "start",
            component: ({ row }) => <ServiceHealthIndicator serviceId={row._hid.toString()} compact />,
        },
        {
            id: "update",
            header: t("Update"),
            position: "start",
            component: ({ row }) => {
                const version = updateByHid.get(row._hid.toString());
                return version ? <Chip size="small" color="warning" label={version} /> : null;
            },
        },
    ], [updateByHid, t]);

    // Card-list counterparts: code-only slot overrides for the layout's unmapped slots.
    const serviceSlotComponents: CardSlotComponents = useMemo(() => ({
        health: (item: IValues) => <ServiceHealthIndicator serviceId={String(item._hid)} compact />,
        update: (item: IValues) => {
            const version = updateByHid.get(String(item._hid));
            return version ? <Chip size="small" color="warning" label={version} /> : null;
        },
    }), [updateByHid]);

    useEffect(() => {
        if (!schema) return;

        if (viewMode === "cardList") {
            // Same info as the table, rendered as a 4-column grid of cards —
            // laid out as a real microservice card (title + description +
            // version/status meta row).
            const cardConfig = getCardListViewConfigFromSchema("microservice", schema.schema, {
                columnsByName: SERVICE_COLUMNS,
                columnsCount: 4,
                displayLayouts: buildMicroserviceCardLayout(schema.schema),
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
            actions={<Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <ServiceAddManaged onAdded={() => setRefreshKey((key) => key + 1)} />
                {modeToggle}
            </Box>}
        />
        <SectionContent>
                {configuration && <ViewProvider
                    key={`${viewMode}-${refreshKey}`}
                    configuration={configuration}
                    requestPath={`services`}
                >
                    <View
                        view={configuration}
                        columnComponents={viewMode === "table" ? serviceColumnComponents : undefined}
                        slotComponents={viewMode === "cardList" ? serviceSlotComponents : undefined}
                    />
                </ViewProvider>}
        </SectionContent>

    </Section>;

}

export default ServicesTableView;
