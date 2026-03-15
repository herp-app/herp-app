import type { ILayout2TabsData } from 'herp-types';
import { LayoutTabsRaw } from '../layout/components/LayoutTabs';
import Layout2Region from './Layout2Region';

type Props = {
    data: ILayout2TabsData;
    slotMap: Map<string, React.ReactNode>;
};

export default function Layout2Tabs({ data, slotMap }: Props) {
    return (
        <LayoutTabsRaw
            label={data.id}
            tabButtons={data.props.tabs.map(tab => ({ label: tab.label, errors: 0 }))}
            tabPanels={data.props.tabs.map(tab => ({
                label: tab.label,
                children: <Layout2Region region={tab.region} slotMap={slotMap} />,
            }))}
        />
    );
}
