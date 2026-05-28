import type { IFilter, ISchema, IView } from 'herp-types';
import type { ViewColumnComponent } from "../../../components/views/table/viewColumnComponents";
import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import { ViewProvider } from '../../../components/views/ViewContext';
import View from '../../../components/views/View';
import { useEffect, useState } from 'react';
import { getTableViewConfigFromSchema } from '../../../components/views/ViewUtils';
import useConfiguration from "../../../utils/useConfiguration";
import { getAdminMenu } from "../adminMenuItems";
import ServiceHealthIndicator from "./ServiceHealthIndicator";


type Props = {

}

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
    const [configuration, setConfiguration] = useState<IView>();
    const {data: schema} = useConfiguration<{schema: ISchema, filterSchema: IFilter}>("/services/schema");

    useEffect(() => {
        if (!schema) return;

        const columnsByName: Array<string> = ["label", "description", "bundle", "installed", "version" ];
        let newConfig = getTableViewConfigFromSchema("microservice", schema.schema, {columnsByName});
        newConfig.filterSchema = {...schema.filterSchema};
        newConfig.viewType.table.rowActions = [
            getAdminMenu("serviceManage"),
        ];

        setConfiguration(newConfig);
    }, [schema]);


    return <Section>
        <SectionHeader
            title="Microservices"
            subtitle="All registered microservices connected to the system"
        />
        <SectionContent>
                {configuration && <ViewProvider
                    configuration={configuration}
                    requestPath={`services`}
                >
                    <View view={configuration} columnComponents={serviceColumnComponents} />
                </ViewProvider>}
        </SectionContent>
        
    </Section>;

}

export default ServicesTableView;
