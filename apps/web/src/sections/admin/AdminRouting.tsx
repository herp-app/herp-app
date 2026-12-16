import type { IMenuLink } from "herp-types";
import { Text } from "herp-ui";
import { Box } from "@mui/material";
import T from "../../components/translation/Translation";
import BundlesForm from "./bundles/BundlesForm";
import BundlesTableView from "./bundles/BundlesTableView";
import FormCreateForm from "./designer/forms/FormCreateForm";
import FormDesigner from "./designer/forms/FormDesigner";
import DisplayCreateForm from "./designer/displays/DisplayCreateForm";
import DisplayDesigner from "./designer/displays/DisplayDesigner";
import TimelineCreateForm from "./designer/timelines/TimelineCreateForm";
import TimelineDesigner from "./designer/timelines/TimelineDesigner";
import DashboardCreateForm from "./designer/dashboards/DashboardCreateForm";
import DashboardDesigner from "./designer/dashboards/DashboardDesigner";
import DashboardsListView from "./designer/dashboards/DashboardsListView";
import ViewCreateForm from "./designer/views/ViewCreateForm";
import ViewDesigner from "./designer/views/ViewDesigner";
import ViewsListView from "./designer/views/ViewsListView";
import MenuDesigner from "./designer/menus/MenuDesigner";
import LayoutsListView from "./designer/layouts/LayoutsListView";
import LayoutDesigner from "./designer/layouts/LayoutDesigner";
import WorkflowDesigner from "./designer/workflows/WorkflowDesigner";
import EntitiesTableView from "./entities/EntitiesTableView";
import EntityForm from "./entities/EntityForm";
import EntityManage from "./entities/EntityManage";
import AppsTableView from "./apps/list/AppsTableView";
import AppMarketplaceSection from "./apps/marketplace/AppMarketplaceSection";
import AssetsSection from "./assets/AssetsSection";
import AssetTypesSection from "./assetTypes/AssetTypesSection";
import AssetTypeForm from "./assetTypes/AssetTypeForm";
import WorkflowsSection from "./WorkflowsSection";
import WorkflowRunsSection from "./workflowRuns/WorkflowRunsSection";
import AppManage from "./apps/manage/AppManage";
import LogViewer from "./systemLogMessages/LogViewer";
import VocabulariesSection from "./vocabularies/VocabulariesSection";

/**
 * @file The pages of the admin area: picks the page of an admin menu by the name of its link.
 */

type Props = {
    link: IMenuLink;
}

export default function AdminRouting (props: Props) {
    const {link} = props;

    switch (link.name) {
        case "bundles":
            return <BundlesTableView />
        case "bundleAdd":
            return <BundlesForm />
        case "bundleEdit":
            return <BundlesForm />

        case "entities":
            return <EntitiesTableView />
        case "entityAdd":
            return <EntityForm />
        case "entityEdit":
            return <EntityForm />
        case "entityManage":
            return <EntityManage />

        case "formDesigner":
            return <FormDesigner />
        case "formCreate":
            return <FormCreateForm />

        case "displayDesigner":
            return <DisplayDesigner />
        case "displayCreate":
            return <DisplayCreateForm />

        case "timelineDesigner":
            return <TimelineDesigner />
        case "timelineCreate":
            return <TimelineCreateForm />

        case "dashboards":
            return <DashboardsListView />
        case "dashboardDesigner":
            return <DashboardDesigner />
        case "dashboardCreate":
            return <DashboardCreateForm />

        case "views":
            return <ViewsListView />
        case "viewDesigner":
            return <ViewDesigner />
        case "viewCreate":
            return <ViewCreateForm />

        case "menuDesigner":
            return <MenuDesigner />

        case "assets":
            return <AssetsSection />
        case "assetTypes":
            return <AssetTypesSection />
        case "assetTypeAdd":
            return <AssetTypeForm />
        case "assetTypeEdit":
            return <AssetTypeForm />
        case "vocabularies":
            return <VocabulariesSection />
        case "apps":
            return <AppsTableView />
        case "appManage":
            return <AppManage />
        case "appMarketplace":
            return <AppMarketplaceSection />

        case "workflows":
            return <WorkflowsSection />
        case "workflowEdit":
            return <WorkflowDesigner />
        case "workflowAdd":
            return <WorkflowDesigner />
        case "workflowRuns":
            return <WorkflowRunsSection />

        case "systemLogMessages":
            return <LogViewer />

        case "layouts":
            return <LayoutsListView />
        case "layoutDesigner":
            return <LayoutDesigner />
        case "layoutAddTemplate":
            return <LayoutDesigner createTemplate />

        default:
            // The admin landing page is the Admin Overview dashboard (the "Admin" menu links to
            // it), so this only hits for an unknown admin link name — a quiet not-found.
            return (
                <Box sx={{ p: 3, color: "text.secondary" }}>
                    <Text variant="body2"><T>Unknown admin page.</T></Text>
                </Box>
            );
    }

}
