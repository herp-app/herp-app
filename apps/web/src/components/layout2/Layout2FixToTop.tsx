import type { ILayout2FixToTopData } from 'herp-types';
import LayoutFixToTop from '../layout/components/LayoutFixToTop';
import Layout2Region from './Layout2Region';

type Props = {
    data: ILayout2FixToTopData;
    slotMap: Map<string, React.ReactNode>;
};

export default function Layout2FixToTop({ data, slotMap }: Props) {
    return (
        <LayoutFixToTop enable={true}>
            <Layout2Region region={data.props.region} slotMap={slotMap} />
        </LayoutFixToTop>
    );
}
