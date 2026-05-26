import type { ILayoutFixToTopData } from 'herp-types';
import LayoutFixToTop from '../layout/components/LayoutFixToTop';
import LayoutRegion from './LayoutRegion';

type Props = {
    data: ILayoutFixToTopData;
    slotMap: Map<string, React.ReactNode>;
};

export default function LayoutFixToTopWrapper({ data, slotMap }: Props) {
    return (
        <LayoutFixToTop enable={true}>
            <LayoutRegion region={data.props.region} slotMap={slotMap} />
        </LayoutFixToTop>
    );
}
