import type { IMenuLink } from "herp-types";
import AdminSection from "./AdminSection";
import BundlesForm from "./bundles/BundlesForm";
import BundlesTableView from "./bundles/BundlesTableView";
import FormCreateForm from "./designer/forms/FormCreateForm";
import FormDesigner2 from "./designer/forms/FormDesigner2";
import MenuDesigner from "./designer/menus/MenuDesigner";
import LayoutsListView from "./designer/layouts2/LayoutsListView";
import LayoutDesigner2 from "./designer/layouts2/LayoutDesigner2";
import WorkflowDesigner from "./designer/workflows/WorkflowDesigner";
import EntitiesTableView from "./entities/EntitiesTableView";
import EntityForm from "./entities/EntityForm";
import EntityManage from "./entities/EntityManage";
import ServicesTableView from "./services/ServicesTableView";
import WorkflowsSection from "./WorkflowsSection";
import ServiceManage from "./services/ServiceManage";
import LogViewer from "./systemLogMessages/LogViewer";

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
            return <FormDesigner2 />
        case "formCreate":
            return <FormCreateForm />

        case "menuDesigner":
            return <MenuDesigner />

        case "services":
            return <ServicesTableView />
        case "serviceManage":
            return <ServiceManage />

        case "workflows":
            return <WorkflowsSection />
        case "workflowEdit":
            return <WorkflowDesigner />
        case "workflowAdd":
            return <WorkflowDesigner />

        case "systemLogMessages":
            return <LogViewer />

        case "layouts2":
            return <LayoutsListView />
        case "layoutDesigner2":
            return <LayoutDesigner2 />
        case "layout2AddTemplate":
            return <LayoutDesigner2 createTemplate />

        default:
            return <AdminSection />
    }
    
}