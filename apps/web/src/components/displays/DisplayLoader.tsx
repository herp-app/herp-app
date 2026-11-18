
import { Grid, Skeleton } from "@mui/material";
import Display from "./Display";
import useConfiguration from "../../utils/useConfiguration";
import type { IDisplay, IValues } from "herp-types";

/**
 * @file Loads a Display configuration by id and renders the given values through it, with the
 * display's host defaults (field design, label placement); a skeleton while it loads.
 */

type Props = {
    values: IValues;
    displayId: string;
}

export default function DisplayLoader (props: Props) {
    const { displayId, values } = props;
    const displayConfigurationPath = '/displays/' + displayId.toString();
    const {data: displayConfiguration} = useConfiguration<IDisplay>(displayConfigurationPath);

    if (!displayConfiguration) {
        return <Grid container spacing={3}>
        {Array.from(Array(3).keys()).map(item => <Grid key={item} item xs={4}>
            <Skeleton variant="rectangular" width="100%" height={50} />
        </Grid>
        )}
    </Grid>
    }

    return <div>
            <Display schema={displayConfiguration.entity.fields} values={values} layouts={displayConfiguration.layouts} defaultFieldDesign={displayConfiguration.defaultFieldDesign} defaultLabelPlacement={displayConfiguration.defaultLabelPlacement} />
        </div>

}
