import { Button, Stack } from "@mui/material";
import { T, type DisplayWidgetProps, type InputWidgetProps } from "herp-widget";
import type { CalculatedPrice } from "../pricing/types.js";
import CalculatedPriceView from "./CalculatedPriceView.js";

/**
 * The computed price of a position as it sits in the form: read-only (the price widget's
 * "Calculate" fills it, a workflow may too), with a way to drop it so the tables apply again.
 * The host frames it (label, description, card).
 */
export function CalculatedPriceInput(props: InputWidgetProps<CalculatedPrice | null>) {
    const { value, onChange, path } = props;
    return (
        <Stack spacing={1} sx={{ mt: 1 }}>
            <CalculatedPriceView calculated={value} />
            {value?.tiers?.length ? (
                <Button size="small" onClick={() => onChange(null, path)} sx={{ alignSelf: "flex-start" }}><T>Remove calculated price</T></Button>
            ) : null}
        </Stack>
    );
}

export function CalculatedPriceDisplay(props: DisplayWidgetProps<CalculatedPrice | null>) {
    return <CalculatedPriceView calculated={props.value} compact />;
}
