import type { ILayoutColumn, ILayoutElementWithRegion } from 'herp-types';
import { Grid } from '@mui/material';
import LayoutDefaultWrapper from './components/LayoutDefaultWrapper';
import LayoutFieldset from './components/LayoutFieldset';
import LayoutFixToTop from './components/LayoutFixToTop';
import { getSxProps } from './LayoutUtils';
import Region from './Region';
import Row from './Row';

type Props = {
    configuration: ILayoutColumn;
    elements: Array<ILayoutElementWithRegion>;
}

const Column = (props: Props) => {
    const { configuration, elements } = props;
    const content = configuration.content;

    let Wrapper = LayoutDefaultWrapper;

    if (configuration.component) {
        if (configuration.component.fieldset) {
            const fieldSetProps = configuration.component.fieldset;
            Wrapper = (props: {children: React.ReactNode}) => <LayoutFieldset {...fieldSetProps}>{props.children}</LayoutFieldset>;
        }
        if (configuration.component.fixToTop) {
            const fieldSetProps = configuration.component.fixToTop;
            Wrapper = (props: {children: React.ReactNode}) => <LayoutFixToTop {...fieldSetProps}>{props.children}</LayoutFixToTop>;
        }
    }
    return (
        <Grid 
            item 
            xs={configuration.size} 
            sx={{
                maxWidth: configuration.style?.flexBasis ? "100% !important" : undefined,
                ...getSxProps(configuration.style)
            }}
            className="layoutColumn"
        >
            <Wrapper>
                {content?.region && <Region configuration={content.region} elements={elements} />}
                {content?.rows && content.rows.map((row, key) => <Row elements={elements} configuration={row} key={key} />)}
            </Wrapper>
        </Grid>
    )
}

export default Column;