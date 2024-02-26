import { IMenuLink } from "../../components/menus/IMenu";
import AdminSection from "./AdminSection";
import BundlesForm from "./bundles/BundlesForm";
import BundlesTableView from "./bundles/BundlesTableView";
import FormCreateForm from "./designer/forms/FormCreateForm";
import FormDesigner from "./designer/forms/FormDesigner";
import WorkflowDesigner from "./designer/workflows/WorkflowDesigner";
import EntitiesTableView from "./entities/EntitiesTableView";
import EntityForm from "./entities/EntityForm";
import EntityManage from "./entities/EntityManage";
import MicroservicesSection from "./MicroservicesSection";
import WorkflowsSection from "./WorkflowsSection";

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

        case "microservices":
            return <MicroservicesSection />

        case "workflows":
            return <WorkflowsSection />
        case "workflowEdit":
            return <WorkflowDesigner />
        case "workflowAdd":
            return <WorkflowDesigner />

        default:
            return <AdminSection />
    }
    
}