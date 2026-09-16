/**
 * Example input widget for a `Field__document` field, e.g. a `price` document on an order position.
 *
 * It shows the three things a widget usually does: read a sibling field of the form
 * (`useFormField`), ask its own app for a computation (`useAppQuery`, here on a button rather
 * than live), and write the result back into the form through the widget props (`onChange`).
 * Everything it imports is provided by the host at runtime — nothing here is bundled twice.
 */
import { useState } from "react";
import { Box, Button, Stack, Typography } from "@mui/material";
import { T, useAppQuery, useFormField, type InputWidgetProps } from "herp-widget";
import { HERP_WIDGET_API_VERSION } from "herp-widget/version";

/** The host refuses a bundle built for another major of the widget API. */
export const widgetApiVersion = HERP_WIDGET_API_VERSION;

/** The document this widget edits; the field's sub-fields decide what is persisted. */
export interface PriceDocument {
    unitPrice?: number;
    source?: string;
    note?: string;
}

/** Widget settings, authored in the designer from the type's `configurationSchema`. */
export interface PriceWidgetConfiguration {
    appName?: string;
    quantityField?: string;
}

type Props = InputWidgetProps<PriceDocument, PriceWidgetConfiguration>;

interface PriceProposal {
    unitPrice: number;
    source: string;
}

export default function PriceInput(props: Props) {
    const { value, onChange, path, widget } = props;
    const appName = widget.configuration.appName ?? "pricing.herp.app";
    const quantity = useFormField(widget.configuration.quantityField ?? "qty");
    const [requested, setRequested] = useState(false);

    const proposal = useAppQuery<PriceProposal>({
        appName,
        path: "/price",
        params: { qty: quantity?.value },
        enabled: requested,
    });

    const apply = () => {
        if (!proposal.data) return;
        // Whole-document write: the form merges it at this widget's path.
        onChange({ ...value, unitPrice: proposal.data.unitPrice, source: proposal.data.source }, path);
    };

    return (
        <Stack spacing={1}>
            <Typography variant="body2">
                <T>Unit price</T>: {value?.unitPrice ?? "–"} {value?.source ? `(${value.source})` : ""}
            </Typography>
            <Box>
                <Button size="small" variant="outlined" onClick={() => setRequested(true)} disabled={proposal.isFetching}>
                    <T>Resolve price</T>
                </Button>
                {proposal.data && (
                    <Button size="small" onClick={apply} sx={{ ml: 1 }}>
                        <T>Apply</T> {proposal.data.unitPrice}
                    </Button>
                )}
            </Box>
        </Stack>
    );
}
