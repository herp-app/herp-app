import type { HerpId, ILayoutElement, LayoutField } from 'herp-types';
import Container from './Container';
import { LayoutProvider } from './LayoutContext';

type Props = {
    elements: Array<ILayoutElement>;
    configuration: LayoutField;
    asLoading?: boolean
    forElement?: HerpId;
}

const Layout = (props: Props) => {
    const { configuration, elements, asLoading, forElement } = props;

    return (
        <LayoutProvider layouts={configuration} loading={asLoading}>
            <Container elements={elements} forElement={forElement}  />
        </LayoutProvider>
    )
    
}

export default Layout;