import type { ILayout2FieldsetData } from 'herp-types';
import { LayoutFieldsetRaw } from '../layout/components/LayoutFieldset';
import Layout2Region from './Layout2Region';

type Props = {
    data: ILayout2FieldsetData;
    slotMap: Map<string, React.ReactNode>;
};

export default function Layout2Fieldset({ data, slotMap }: Props) {
    return (
        <LayoutFieldsetRaw _hid="" label={data.props.label}>
            <Layout2Region region={data.props.region} slotMap={slotMap} />
        </LayoutFieldsetRaw>
    );
}
