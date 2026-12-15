import { useMemo, useState } from "react";
import { Button, Collapse, Divider, Icon, Stack } from "herp-ui";
import { T, type DisplayWidgetProps, type InputWidgetProps } from "herp-widget";
import { entryRef, providedPricesOf } from "../pricing/providedPrices.js";
import type { ProvidedPrice } from "../pricing/types.js";
import { ProvidedPriceView } from "./ProvidedPriceView.js";
import { useContextUnitSymbol } from "./TierView.js";
import { useProviderStates } from "./useProviderStates.js";
import styles from "./price.module.css";

/**
 * @file The `providedPricesInput` and `providedPricesDisplay` widgets: the default widgets of the
 * field `providedPrices`. They show every entry other apps provide behind one line that unfolds
 * them (folded at first, in forms and on pages, the tiers with the unit of the article), and
 * nothing at all while there is none: the form places the field so that a provider can write into it, but an installation
 * without a provider app sees neither a label nor an empty list. The input removes only an entry
 * of an app that is no longer installed: any other entry its provider would write again, so it is
 * changed at its source. A provider brings its own widget for its entries in the slot
 * `priceProviders`.
 */

/**
 * The entries behind one line that unfolds them. Folded at first, in forms and on pages alike: the
 * provided prices are background to the price, looked at now and then. Nothing at all while there
 * is no entry.
 */
function ProvidedPriceList(props: { value: unknown; onRemove?: (entry: ProvidedPrice) => void }) {
    const { value, onRemove } = props;
    const entries = useMemo(() => providedPricesOf(value), [value]);
    const { stateOf } = useProviderStates(entries);
    const unit = useContextUnitSymbol();
    const [open, setOpen] = useState(false);
    // Nothing to show while no app provides a price: an installation without a provider sees no trace of the list.
    if (entries.length === 0) {
        return null;
    }
    return (
        <Stack spacing={1}>
            <Button size="small" variant="text" className={styles.start} aria-expanded={open}
                startIcon={<Icon name={open ? "expand_more" : "chevron_right"} size="md" />} onClick={() => setOpen(!open)}>
                <T>Provided prices</T> ({entries.length})
            </Button>
            <Collapse in={open} unmountOnExit>
                <Stack spacing={1.5}>
                    {entries.map((entry, index) => (
                        <Stack key={entry._hid ?? entryRef(entry)} spacing={1.5}>
                            {index > 0 && <Divider />}
                            <ProvidedPriceView entry={entry} state={stateOf(entry.provider)} unit={unit}
                                onRemove={onRemove ? () => onRemove(entry) : undefined} />
                        </Stack>
                    ))}
                </Stack>
            </Collapse>
        </Stack>
    );
}

export function ProvidedPricesInput(props: InputWidgetProps<Array<ProvidedPrice> | null>) {
    const { value, onChange, path } = props;
    const remove = (entry: ProvidedPrice) => {
        const list = Array.isArray(value) ? value : [];
        onChange(list.filter((stored) => !(stored.provider === entry.provider && stored.key === entry.key)), path);
    };
    // The form shows no label for the field (hideLabel): the list names itself, and only when it has entries.
    return <ProvidedPriceList value={value} onRemove={remove} />;
}

export function ProvidedPricesDisplay(props: DisplayWidgetProps<Array<ProvidedPrice> | null>) {
    return <ProvidedPriceList value={props.value} />;
}
