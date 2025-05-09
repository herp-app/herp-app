import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";
import { ViewProvider } from '../../components/views/ViewContext';
import View from '../../components/views/View';
import { IFilter, ISchema, IView } from 'herp-types';
import { useEffect, useState } from 'react';
import { getTableViewConfigFromSchema } from '../../components/views/ViewUtils';
import useConfiguration from "../../utils/useConfiguration";


type Props = {

}

const MicroservicesSection= (props: Props) => {
    const [configuration, setConfiguration] = useState<IView>();
    const {data: schema} = useConfiguration<{schema: ISchema, filterSchema: IFilter}>("/services/schema");

    useEffect(() => {
        if (!schema) return;

        const columnsByName: Array<string> = ["label", "description", "bundle", "installed", "version" ];
        let newConfig = getTableViewConfigFromSchema("microservice", schema.schema, {columnsByName});
        newConfig.filterSchema = {...schema.filterSchema};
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
                    <View view={configuration} />
                </ViewProvider>}
        </SectionContent>
        
    </Section>;

}

export default MicroservicesSection;
