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
import AppHealthIndicator from "./AppHealthIndicator";
import { APP_UPDATES_QUERY_KEY } from "./appQueries";
import { Avatar, Box, Chip, ToggleButton, ToggleButtonGroup } from "@mui/material";
import ExtensionIcon from "@mui/icons-material/Extension";
import { useQuery } from "@tanstack/react-query";
import { assetPreviewUrl } from "../../../components/assets/assetUtils";
import TableRowsIcon from "@mui/icons-material/TableRows";
import GridViewIcon from "@mui/icons-material/GridView";
import { useT } from "../../../components/translation/Translation";
import AppAddManaged from "./AppAddManaged";
import { getHid } from '../../../utils/helper';

/**
 * @file Apps admin view: the registered apps as a code-built view with health and update
 * information.
 */


type Props = {

}

type AppsViewMode = "table" | "cardList";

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
 * A real card layout for an app — only the important fields:
 * the app name as a plain title, the description below it, and a
 * two-column meta row with version + installed status. Rendered inline
 * (no persisted Display config) since the whole Apps view is built
 * in code; the Display engine still resolves it like any other layout.
 */
function buildAppCardLayout(schema: ISchema): LayoutField {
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
        _hid: "Layout.appCard",
        type: "layout",
        bundle: "system",
        name: "appCard",
        label: "App Card",
        root: {
            id: "root",
            layout: "stack",
            gap: "sm",
            elements: [
                {
                    // Title row: the app's icon, its name, then update badge and the live
                    // health lamp (code-only slot overrides — see the slot components) top-right.
                    region: {
                        id: "titleRow",
                        layout: "grid",
                        // The icon is a fixed 40px avatar — the narrowest track it fits keeps the
                        // title's share close to what it had before the icon moved in.
                        columns: [{ span: 1 }, { span: 7 }, { span: 2 }, { span: 2 }],
                        gap: "sm",
                        elements: [
                            { slot: { id: "icon" } },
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

const AppsTableView = (props: Props) => {
    const t = useT();
    const [viewMode, setViewMode] = useState<AppsViewMode>("cardList");
    const [refreshKey, setRefreshKey] = useState(0);
    const [configuration, setConfiguration] = useState<IView>();
    const {data: schema} = useConfiguration<{schema: ISchema, filterSchema: IFilter}>("/apps/schema");

    // The badge feed: one aggregate answer for the whole list, read-only and server-cached — the
    // actual discovery is the core's hourly sweep (or the manual check in the update wizard).
    const { data: pendingUpdates } = useQuery<{ updates: Array<{ appHid: string; version: string }> }>(
        APP_UPDATES_QUERY_KEY,
        { refetchInterval: 120_000, refetchOnWindowFocus: false, retry: false },
    );
    const updateByHid = useMemo(
        () => new Map((pendingUpdates?.updates ?? []).map((entry) => [entry.appHid, entry.version])),
        [pendingUpdates],
    );

    // Synthetic columns — the app entity has neither a "health" nor an "update" field,
    // so both ride the generic columnComponents mechanism rather than real columns.
    const appColumnComponents: ViewColumnComponent[] = useMemo(() => [
        {
            id: "icon",
            header: "",
            position: "start",
            // Always through <img> (the Avatar's src) — never inline: an svg icon is app-
            // shipped content, and image contexts are where its scripts cannot run.
            component: ({ row }) => (
                <Avatar src={row.icon ? assetPreviewUrl(String(row.icon)) : undefined} alt={String(row.label ?? "")} variant="rounded" sx={{ width: 28, height: 28 }}>
                    <ExtensionIcon fontSize="inherit" />
                </Avatar>
            ),
        },
        {
            id: "health",
            header: "Status",
            position: "start",
            component: ({ row }) => <AppHealthIndicator appId={getHid(row._hid)} compact />,
        },
        {
            id: "update",
            header: t("Update"),
            position: "start",
            component: ({ row }) => {
                const version = updateByHid.get(getHid(row._hid));
                return version ? <Chip size="small" color="warning" label={version} /> : null;
            },
        },
    ], [updateByHid, t]);

    // Card-list counterparts: code-only slot overrides for the layout's unmapped slots.
    const appSlotComponents: CardSlotComponents = useMemo(() => ({
        icon: (item: IValues) => (
            <Avatar src={item.icon ? assetPreviewUrl(String(item.icon)) : undefined} alt={String(item.label ?? "")} variant="rounded" sx={{ width: 40, height: 40 }}>
                <ExtensionIcon fontSize="small" />
            </Avatar>
        ),
        health: (item: IValues) => <AppHealthIndicator appId={String(item._hid)} compact />,
        update: (item: IValues) => {
            const version = updateByHid.get(String(item._hid));
            return version ? <Chip size="small" color="warning" label={version} /> : null;
        },
    }), [updateByHid]);

    useEffect(() => {
        if (!schema) return;

        if (viewMode === "cardList") {
            // Same info as the table, rendered as a 4-column grid of cards —
            // laid out as a real app card (title + description +
            // version/status meta row).
            const cardConfig = getCardListViewConfigFromSchema("app", schema.schema, {
                columnsByName: SERVICE_COLUMNS,
                columnsCount: 4,
                displayLayouts: buildAppCardLayout(schema.schema),
            });
            cardConfig.filterSchema = {...schema.filterSchema};
            cardConfig._hid = "admin.appCards";
            cardConfig.viewType.cardList.itemActions = [
                getAdminMenu("appManage"),
            ];
            setConfiguration(cardConfig);
            return;
        }

        const newConfig = getTableViewConfigFromSchema("app", schema.schema, {columnsByName: SERVICE_COLUMNS});
        newConfig.filterSchema = {...schema.filterSchema};
        newConfig.viewType.table.rowActions = [
            getAdminMenu("appManage"),
        ];

        setConfiguration(newConfig);
    }, [schema, viewMode]);

    const modeToggle = useMemo(() => (
        <ToggleButtonGroup
            size="small"
            exclusive
            value={viewMode}
            onChange={(_e, next: AppsViewMode | null) => { if (next) setViewMode(next); }}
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
            title="Apps"
            subtitle="All registered apps connected to the system"
            actions={<Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <AppAddManaged onAdded={() => setRefreshKey((key) => key + 1)} />
                {modeToggle}
            </Box>}
        />
        <SectionContent>
                {configuration && <ViewProvider
                    key={`${viewMode}-${refreshKey}`}
                    configuration={configuration}
                    requestPath={`apps`}
                >
                    <View
                        view={configuration}
                        columnComponents={viewMode === "table" ? appColumnComponents : undefined}
                        slotComponents={viewMode === "cardList" ? appSlotComponents : undefined}
                    />
                </ViewProvider>}
        </SectionContent>

    </Section>;

}

export default AppsTableView;
