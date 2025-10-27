import type { ILayoutElementWithRegion, ILayoutRegion } from 'herp-types';
import { Grid } from '@mui/material';
import Skeleton from '@mui/material/Skeleton';
import { useLayoutState } from './LayoutContext';
import { getSxProps } from './LayoutUtils';

type Props = {
    configuration: ILayoutRegion;
    elements: Array<ILayoutElementWithRegion>;
}

export default function Region (props: Props) {
    const { configuration, elements } = props;
    const {loading} = useLayoutState();

    const elementsToPlace = elements.filter(elem => elem.region === configuration.name);
    
    if (loading) {
        return <>
            {elementsToPlace.map((element, index) => <Skeleton key={(element.hid as string) + "-" + index} width="100%" height={50} variant="rectangular" />)}
        </>;
    }
    return <Grid 
        container
        columnSpacing={4}
        className="layoutRegion"
    >
        {elementsToPlace.sort((a, b) => a.weight - b.weight).map((element, index) => {
            return <Grid
                key={(element.hid as string) + "-" + index}
                item
                xs={element.size ? element.size  : 12}
                sx={getSxProps(configuration.style)}
            >
                {element.component}
            </Grid>;
        })}
    </Grid>
}