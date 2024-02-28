import { Grid, Skeleton } from "@mui/material";

type Props = {
    columns?: number;
    rows?: number;
}

export default function LoadingGrid(props: Props) {
    const {columns, rows} = {columns: 1, rows: 1, ...props};

    return  <Grid container spacing={3} width="100%">
            {Array.from(Array(columns * rows).keys()).map(col => <Grid key={col} item xs={Math.round(12 / columns)}>
                <Skeleton variant="rectangular" width="100%" height={50} />
            </Grid>
            )}
        </Grid>
}