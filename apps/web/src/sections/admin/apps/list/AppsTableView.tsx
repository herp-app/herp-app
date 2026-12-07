import type { IFilter, ISchema, IValues, IView } from "herp-types";
import type { ViewColumnComponent } from "../../../../components/views/table/viewColumnComponents";
import type { CardSlotComponents } from "../../../../components/views/cardList/ViewCardListGrid";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Icon, ToggleGroup } from "herp-ui";
import Section from "../../../../ui/section/Section";
import SectionHeader from "../../../../ui/section/SectionHeader";
import SectionContent from "../../../../ui/section/SectionContent";
import { ViewProvider } from "../../../../components/views/ViewContext";
import View from "../../../../components/views/View";
import { getCardListViewConfigFromSchema, getTableViewConfigFromSchema } from "../../../../components/views/ViewUtils";
import { useT } from "../../../../components/translation/Translation";
import useConfiguration from "../../../../utils/useConfiguration";
import { getHid } from "../../../../utils/helper";
import { getAdminMenu } from "../../adminMenuItems";
import AppHealthIndicator from "../shared/AppHealthIndicator";
import { APP_UPDATES_POLL_INTERVAL, APP_UPDATES_QUERY_KEY } from "../shared/appQueries";
import useTabNavigate from "../../../../app/tabs/useTabNavigate";
import AppMarketplace from "../marketplace/AppMarketplace";
import { AppIcon, AppUpdateChip } from "./AppListCells";
import { buildAppCardLayout } from "./appCardLayout";
import styles from "./AppsTableView.module.css";

/**
 * @file The apps list of the admin area: all registered apps as a table or as cards, with the
 * health and the waiting update of each app. Above them the marketplace recommends the apps that are
 * not installed yet (left out when every app is installed). "Add app" opens the marketplace page.
 * The view is built in code from the app schema.
 */

type AppsViewMode = "table" | "cardList";

// The fields shown in both views. Icon, health and update are no fields of the app. The table
// adds them as extra columns, the card list as extra slots.
const APP_COLUMNS = ["label", "description", "bundle", "installed", "version"];

/** The table of the apps: the fields as columns, each row opens the page of its app. */
function tableConfigurationOf(schema: ISchema, filterSchema: IFilter): IView {
    const configuration = getTableViewConfigFromSchema("app", schema, { columnsByName: APP_COLUMNS });
    configuration.filterSchema = { ...filterSchema };
    configuration.viewType.table.rowActions = [getAdminMenu("appManage")];
    return configuration;
}

/** The same apps as a grid of cards, four in a row, each with the app card layout. */
function cardListConfigurationOf(schema: ISchema, filterSchema: IFilter): IView {
    const configuration = getCardListViewConfigFromSchema("app", schema, {
        columnsByName: APP_COLUMNS,
        columnsCount: 4,
        displayLayouts: buildAppCardLayout(schema),
    });
    configuration.filterSchema = { ...filterSchema };
    configuration._hid = "admin.appCards";
    configuration.viewType.cardList.itemActions = [getAdminMenu("appManage")];
    return configuration;
}

const AppsTableView = () => {
    const t = useT();
    const { go } = useTabNavigate();
    const [viewMode, setViewMode] = useState<AppsViewMode>("cardList");
    const [refreshKey, setRefreshKey] = useState(0);
    const [configuration, setConfiguration] = useState<IView>();
    const { data: schema } = useConfiguration<{ schema: ISchema; filterSchema: IFilter }>("/apps/schema");

    // One answer for the whole list. The server caches it. The core looks for updates every
    // hour, and the update wizard can check by hand.
    const { data: pendingUpdates } = useQuery<{ updates: Array<{ appHid: string; version: string }> }>(
        APP_UPDATES_QUERY_KEY,
        { refetchInterval: APP_UPDATES_POLL_INTERVAL, refetchOnWindowFocus: false, retry: false },
    );
    const updateByHid = useMemo(
        () => new Map((pendingUpdates?.updates ?? []).map((entry) => [entry.appHid, entry.version])),
        [pendingUpdates],
    );

    // The extra columns of the table.
    const appColumnComponents: ViewColumnComponent[] = useMemo(() => [
        {
            id: "icon",
            header: "",
            position: "start",
            component: ({ row }) => <AppIcon icon={row.icon} label={row.label} size={28} placeholderSize="inherit" />,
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
            component: ({ row }) => <AppUpdateChip version={updateByHid.get(getHid(row._hid))} />,
        },
    ], [updateByHid, t]);

    // The same cells for the card list. They fill the slots of the card layout that have no field.
    const appSlotComponents: CardSlotComponents = useMemo(() => ({
        icon: (item: IValues) => <AppIcon icon={item.icon} label={item.label} size={40} placeholderSize="small" />,
        health: (item: IValues) => <AppHealthIndicator appId={getHid(item._hid)} compact />,
        update: (item: IValues) => <AppUpdateChip version={updateByHid.get(getHid(item._hid))} />,
    }), [updateByHid]);

    useEffect(() => {
        if (!schema) return;
        setConfiguration(viewMode === "cardList"
            ? cardListConfigurationOf(schema.schema, schema.filterSchema)
            : tableConfigurationOf(schema.schema, schema.filterSchema));
    }, [schema, viewMode]);

    const reloadList = useCallback(() => setRefreshKey((key) => key + 1), []);

    const modeToggle = useMemo(() => (
        <ToggleGroup<AppsViewMode>
            size="small"
            iconOnly
            value={viewMode}
            onValueChange={setViewMode}
            options={[
                { value: "table", label: t("Table"), icon: "table_rows" },
                { value: "cardList", label: t("Card list"), icon: "grid_view" },
            ]}
        />
    ), [viewMode, t]);

    return (
        <Section>
            <SectionHeader
                title="Apps"
                actions={(
                    <div className={styles.actions}>
                        <Button size="small" startIcon={<Icon name="add" size="md" />} onClick={() => go(getAdminMenu("appMarketplace"))}>
                            {t("Add app")}
                        </Button>
                        {modeToggle}
                    </div>
                )}
            />
            <SectionContent>
                <AppMarketplace variant="recommendations" onChanged={reloadList} />
                {configuration && (
                    <ViewProvider
                        key={`${viewMode}-${refreshKey}`}
                        configuration={configuration}
                        requestPath="apps"
                    >
                        <View
                            view={configuration}
                            columnComponents={viewMode === "table" ? appColumnComponents : undefined}
                            slotComponents={viewMode === "cardList" ? appSlotComponents : undefined}
                        />
                    </ViewProvider>
                )}
            </SectionContent>
        </Section>
    );
};

export default AppsTableView;
