import type { IFilter, ISchema, IView } from "herp-types";
import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import { ViewProvider } from '../../../components/views/ViewContext';
import View from '../../../components/views/View';
import { useEffect, useState } from 'react';
import { getTableViewConfigFromSchema } from '../../../components/views/ViewUtils';
import useConfiguration from "../../../utils/useConfiguration";
import { getAdminMenu } from "../adminMenuItems";


type Props = {

}

const BundlesTableView= (props: Props) => {
    const [configuration, setConfiguration] = useState<IView>();
    const {data: schema} = useConfiguration<{schema: ISchema, filterSchema: IFilter}>("/bundles/schema");

    useEffect(() => {
        if (!schema) return;
        const columnsByName: Array<string> = ["icon", "label", "description"];
        let newConfig = getTableViewConfigFromSchema("bundle", schema.schema, {columnsByName});
        newConfig.filterSchema = {...schema.filterSchema};
        newConfig.actions = [
            getAdminMenu("bundleAdd"),
        ];
        newConfig.viewType.table.rowActions = [
            getAdminMenu("bundleEdit"),
        ];
        setConfiguration(newConfig);
    }, [schema]);


    return <Section>
        <SectionHeader
            title="Bundles"
            subtitle="All bundles defining functionality."
        />
        <SectionContent>
                {configuration && <ViewProvider
                    configuration={configuration}
                    requestPath={`bundles`}
                >
                    <View view={configuration} />
                </ViewProvider>}
        </SectionContent>
        
    </Section>;

}

export default BundlesTableView;
