import { HerpId } from '../../app/IApp';
import Container from './Container';
import { ILayoutElement, LayoutField } from './ILayout';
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