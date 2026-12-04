import { Button, Stack } from "herp-ui";
import { T, type DisplayWidgetProps, type InputWidgetProps } from "herp-widget";
import type { CalculatedPrice } from "../pricing/types.js";
import CalculatedPriceView from "./CalculatedPriceView.js";
import styles from "./price.module.css";

/**
 * @file The `calculatedPriceInput` and `calculatedPriceDisplay` widgets: the default widgets of
 * the calculated price field. They show what another app computed. The input can only remove it,
 * so the price tables apply again. An app that computes prices brings its own widgets for the field.
 */

export function CalculatedPriceInput(props: InputWidgetProps<CalculatedPrice | null>) {
    const { value, onChange, path } = props;
    return (
        <Stack spacing={1} className={styles.root}>
            <CalculatedPriceView calculated={value} />
            {value?.tiers?.length ? (
                <Button size="small" variant="text" className={styles.start} onClick={() => onChange(null, path)}><T>Remove calculated price</T></Button>
            ) : null}
        </Stack>
    );
}

export function CalculatedPriceDisplay(props: DisplayWidgetProps<CalculatedPrice | null>) {
    return <CalculatedPriceView calculated={props.value} compact />;
}
