import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";
import { ViewProvider } from '../../components/views/ViewContext';
import View from '../../components/views/View';
import { IView } from '../../components/views/IView';
import { useEffect, useState } from 'react';
import { ISchema } from '../../components/fields/ISchema';
import { getTableViewConfigFromSchema } from '../../components/views/ViewUtils';
import useConfiguration from "../../utils/useConfiguration";
import { getAdminMenu } from "./adminMenuItems";


type Props = {

}

const WorkflowsSection= (props: Props) => {
    const [configuration, setConfiguration] = useState<IView>();
    const {data: schema} = useConfiguration<{schema: ISchema, filterSchema: ISchema}>("/workflows/schema")

    useEffect(() => {
        if (!schema) return;

        const columnsByName: Array<string> = ["label", "description", "bundle", ];
        let newConfig = getTableViewConfigFromSchema("workflows", schema.schema, {columnsByName});
        newConfig.filterSchema = {...schema.filterSchema};
        newConfig.actions = [
            getAdminMenu("workflowAdd"),
        ];
        newConfig.viewType.table.rowActions = [
            getAdminMenu("workflowEdit"),
        ];
        setConfiguration(newConfig);
    }, [schema]);


    return <Section>
        <SectionHeader
            title="Workflows"
            subtitle="List of all workflows integrated into the system"
        />
        <SectionContent>
                {configuration && <ViewProvider
                    configuration={configuration}
                    requestPath={`workflows`}
                >
                    <View view={configuration} />
                </ViewProvider>}
        </SectionContent>
        
    </Section>;

}

export default WorkflowsSection;
