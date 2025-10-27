import type { ILayoutElementWithRegion, ILayoutRow } from 'herp-types';
import { Grid } from '@mui/material';
import Column from './Column';
import LayoutTabs from './components/LayoutTabs';
import { getSxProps } from './LayoutUtils';

type Props = {
    configuration: ILayoutRow;
    elements: Array<ILayoutElementWithRegion>;
}

const Row = (props: Props) => {
    const { configuration, elements } = props;
    
    if (configuration?.component?.tabs) {
        return <LayoutTabs elements={elements} columns={configuration.columns} tabs={configuration.component.tabs} />
    }
    
    return (
        <Grid 
            container 
            spacing={4}
            sx={getSxProps(configuration.style)}
            className="layoutRow"
        >
            {configuration.columns.map((column, key) => <Column  elements={elements} configuration={column} key={key} />)}
        </Grid>
    )
}

export default Row;