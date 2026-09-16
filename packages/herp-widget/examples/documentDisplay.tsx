/**
 * Example display widget for the same `price` document: what a Display, a table cell or a
 * timeline shows. Display widgets get the value and the field, never the form.
 */
import { Chip, Stack, Typography } from "@mui/material";
import { T, type DisplayWidgetProps } from "herp-widget";
import { HERP_WIDGET_API_VERSION } from "herp-widget/version";
import type { PriceDocument } from "./documentInput.js";

export const widgetApiVersion = HERP_WIDGET_API_VERSION;

export default function PriceDisplay(props: DisplayWidgetProps<PriceDocument | null>) {
    const { value } = props;
    if (!value?.unitPrice) {
        return <Typography variant="body2" color="text.secondary"><T>No price</T></Typography>;
    }
    return (
        <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2">{value.unitPrice}</Typography>
            {value.source && <Chip size="small" label={value.source} />}
        </Stack>
    );
}
