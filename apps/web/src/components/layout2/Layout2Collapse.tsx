import type { ILayout2CollapseData } from 'herp-types';
import { LayoutFieldsetRaw } from '../layout/components/LayoutFieldset';
import Layout2Region from './Layout2Region';

type Props = {
    data: ILayout2CollapseData;
    slotMap: Map<string, React.ReactNode>;
};

export default function Layout2Collapse({ data, slotMap }: Props) {
    return (
        <LayoutFieldsetRaw _hid="" label={data.props.title} collapsed={!data.props.defaultOpen}>
            <Layout2Region region={data.props.region} slotMap={slotMap} />
        </LayoutFieldsetRaw>
    );
}
