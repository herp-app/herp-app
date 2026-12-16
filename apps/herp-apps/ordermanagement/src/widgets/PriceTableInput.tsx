import { Fragment, useMemo, useState } from "react";
import type * as React from "react";
import { Alert, CircularProgress, Icon, IconButton, Select, Stack, Text, TextField, Tooltip, type SelectOption } from "herp-ui";
import { T, useConfiguration, useFormField, useFormInitialValues, useFormSchema, useOpenRecord, useT, type InputWidgetProps } from "herp-widget";
import { enumerationItemLabel } from "herp-types";
import type { EnumerationItemsHolder } from "herp-types";
import { cleanTiers, compareTier, selectTier, tierOfDraft } from "../pricing/tiers.js";
import {
    PROVIDED_FIELD, entryRef, followedEntry, linkableEntries, perTierLinks, pricelessEntries, providedPricesOf, resolveTiers, withTierLinks,
} from "../pricing/providedPrices.js";
import { computingProviders } from "../pricing/providerChannel.js";
import { currencySign, eur, type PriceTable, type PriceTableOrigin, type PriceTier } from "../pricing/types.js";
import DeviationChip from "./DeviationChip.js";
import { amountOf, formatMoney, hidOf } from "./priceFormat.js";
import { useComparisonProvided } from "./useComparisonProvided.js";
import { usePriceProviderChannel } from "./usePriceProviderChannel.js";
import { useProviderStates } from "./useProviderStates.js";
import styles from "./price.module.css";

/**
 * @file The `priceTableInput` widget. It works the same wherever a price table sits: on a product,
 * a variant, a customer article info or a record of another app that uses the field (a contract
 * price). It edits the tiers, shows next to each the provided price that applies at its quantity
 * (what the article's calculation says, muted when the provided price has no tier of that very
 * quantity) with the deviation, and links a tier to it with one button: a linked tier (green)
 * always sells at the provided price and is no longer typed. All tiers can be linked at once, and a
 * typed quantity without a price is a linked tier. A typed price carries its currency behind it.
 * The head of the provided price opens the record behind it (a calculation result), once it is stored.
 * The tiers are a grid, not a table: in a narrow container the provided price of a tier moves to a
 * line of its own below the tier, so nothing is cut off.
 * The provided prices are the record's own, or
 * those of its variant, else its product, for a record that keeps none. A customer price keeps its
 * own while it has entries (another app's price for its customer, with surcharges, say). A provider that could not
 * price the article says why, and a spinner shows while one computes in the form. A table an older
 * version linked as a whole is shown linked tier by tier. The table's `deviationPercent` is no
 * longer written: the widgets compute the deviation from the provided prices, and a save drops what
 * an older version stored.
 */

type Props = InputWidgetProps<PriceTable | null>;

const ORIGIN_LABELS: Record<PriceTableOrigin, string> = {
    manual: "Manual",
    product: "Product price table",
    // How older versions linked a whole table: shown tier by tier, never offered.
    provided: "Linked to a provided price",
    imported: "Imported",
    calculated: "Linked (older version)",
};

const NO_TABLE: PriceTable = {};

/**
 * The unit a tier price is per: the article's own `unit` (a variant's or product's form), or the
 * one of the article a record references (a customer article info's variant or product, when the
 * form holds it populated). Labelled by the unit field's items when the schema carries them.
 */
function articleUnit(schema: Record<string, unknown>, fields: { unit?: unknown; variant?: unknown; product?: unknown }): string | undefined {
    const populated = (value: unknown): string | undefined =>
        value && typeof value === "object" && typeof (value as { unit?: unknown }).unit === "string" ? (value as { unit: string }).unit : undefined;
    const key = typeof fields.unit === "string" && fields.unit ? fields.unit : populated(fields.variant) ?? populated(fields.product);
    if (!key) return undefined;
    // Items are documents ({ label, … }) or, in older schemas, the label alone.
    return enumerationItemLabel(schema.unit as EnumerationItemsHolder | undefined, key) ?? key;
}

/** The value at a path of the record the form was opened with. */
function valueAt(record: unknown, segments: ReadonlyArray<string | number>): unknown {
    let node: unknown = record;
    for (const segment of segments) {
        if (!node || typeof node !== "object") return undefined;
        node = (node as Record<string, unknown>)[String(segment)];
    }
    return node;
}

/**
 * The price table of a record: its tiers (per unit of the article), the provided price they are
 * compared with and the link of each tier to it.
 *
 * The origin is only a choice where there is one: a variant without tiers of its own can be priced
 * by its product's table (shown read-only, offered when the product has tiers). "Imported" is set by
 * other apps and only kept here. Editing a tier makes the table the record's own.
 */
export default function PriceTableInput(props: Props) {
    const { value, onChange, path } = props;
    const t = useT();
    const openRecord = useOpenRecord();
    const initialValues = useFormInitialValues();
    const product = useFormField("product");
    const variant = useFormField("variant");
    // A customer price (a customer article info, a contract price) names a customer.
    const customerField = useFormField("customer");
    const schema = useFormSchema() as unknown as Record<string, unknown>;
    const unitField = useFormField("unit");
    const unit = articleUnit(schema, { unit: unitField?.value, variant: variant?.value, product: product?.value });
    const [draft, setDraft] = useState<{ qty: string; price: string }>({ qty: "", price: "" });

    // The provided prices sit next to the table. The form's value when the form renders the field,
    // else the ones of the record as it was opened.
    const providedPath = [...path.slice(0, -1), PROVIDED_FIELD];
    const providedField = useFormField(providedPath.join("."));
    const providedValue = providedField ? providedField.value : valueAt(initialValues, providedPath);
    const ownEntries = useMemo(() => providedPricesOf(providedValue), [providedValue]);
    // What the tiers follow and are compared with: the record's own provided prices, or those of
    // its article when the record keeps none. The record's type tells for a table of the record
    // itself; a table inside a row has provided prices next to it only when the form places them.
    const ownSchema = providedField ? { [PROVIDED_FIELD]: providedField } : path.length === 1 ? schema : undefined;
    const articleProvided = useComparisonProvided(providedValue, ownSchema, { variant: variant?.value, product: product?.value, customer: customerField?.value });
    const entries = useMemo(() => providedPricesOf(articleProvided), [articleProvided]);
    const { ranking, stateOf } = useProviderStates(entries);

    // A table an older version linked as a whole is edited linked tier by tier.
    const stored = value ?? NO_TABLE;
    const table = useMemo(() => perTierLinks(stored, entries, ranking), [stored, entries, ranking]);
    const tiers = useMemo(() => table.tiers ?? [], [table.tiers]);
    const origin: PriceTableOrigin = table.origin ?? "manual";
    const hasLinked = tiers.some((tier) => tier.linked);

    const linkable = useMemo(() => linkableEntries(entries, ranking), [entries, ranking]);
    // The provided price the tiers follow and are compared with: the one the table names, else the
    // first. A named one that is gone is replaced only while no tier follows it.
    const reference = followedEntry(table, entries, ranking) ?? (hasLinked ? undefined : linkable[0]);
    const referenceTiers = useMemo(() => cleanTiers(reference?.tiers), [reference?.tiers]);
    const hasReference = referenceTiers.length > 0;
    const referenceName = reference ? reference.label ?? reference.key : undefined;
    const resolved = useMemo(() => resolveTiers(table, entries, ranking), [table, entries, ranking]);
    // Providers that could not price the article say why.
    const priceless = useMemo(() => pricelessEntries(entries, ranking), [entries, ranking]);
    const computing = computingProviders(usePriceProviderChannel()) !== "";

    // A variant's form names its product (a product's does not, a customer article info names a
    // customer): only a variant can be priced by its product's table.
    const variantForm = Boolean(schema.product) && !schema.customer;
    const productHid = variantForm ? hidOf(product?.value) : undefined;
    const { data: productRecord } = useConfiguration<{ priceTable?: PriceTable | null }>(
        productHid ? `/content/masterdata/product/${productHid}` : undefined,
        { staleTime: 30_000 },
    );
    const populatedProduct = product?.value && typeof product.value === "object" ? product.value as { priceTable?: PriceTable | null } : undefined;
    const productTiers = useMemo(() => cleanTiers((productRecord?.priceTable ?? populatedProduct?.priceTable)?.tiers), [productRecord, populatedProduct]);

    // The deviation is not stored: a stored one goes stale when the provider recalculates its entry.
    const write = (patch: Partial<PriceTable>) => {
        const { deviationPercent: _stale, ...rest } = table;
        onChange({ ...rest, ...patch }, path);
    };

    // Editing a tier makes the table the record's own: a variant priced by its product gets tiers of its own.
    const editTiers = (next: Array<PriceTier>) => write({ tiers: next, ...(origin !== "manual" && origin !== "imported" ? { origin: "manual" as PriceTableOrigin } : {}) });
    const updateTier = (index: number, patch: Partial<PriceTier>) => {
        editTiers(tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)));
    };
    const removeTier = (index: number) => editTiers(tiers.filter((_, i) => i !== index));
    /** The table follows this entry from now on, also when another app provides a price. */
    const follow = (): Partial<PriceTable> => (reference ? { sourceRef: entryRef(reference) } : {});
    // The typed row becomes a tier with "+", with Enter and when the row is left. So a row that
    // was typed and then saved without "+" is not lost. A quantity without a price follows the
    // provided price.
    const draftTier = tierOfDraft(draft, hasReference ? referenceTiers : undefined);
    const addTier = () => {
        if (!draftTier) return;
        write({
            tiers: cleanTiers([...tiers.filter((entry) => entry.qty !== draftTier.qty), draftTier]),
            ...(origin !== "manual" && origin !== "imported" ? { origin: "manual" as PriceTableOrigin } : {}),
            ...(draftTier.linked ? follow() : {}),
        });
        setDraft({ qty: "", price: "" });
    };
    const leaveDraftRow = (event: React.FocusEvent<HTMLDivElement>) => {
        // Moving between the two inputs of the row is not leaving it.
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        addTier();
    };
    /** Links tiers to the provided price or sets them by hand again. */
    const setLinks = (which: ReadonlyArray<number> | "all", link: boolean) => onChange(withTierLinks(table, which, link, reference), path);
    const setOrigin = (next: PriceTableOrigin) => {
        if (next === "product") {
            write({ origin: "product", tiers: [] });
        } else {
            write({ origin: next });
        }
    };
    const originKeys: Array<PriceTableOrigin> = [
        "manual",
        ...(variantForm && (productTiers.length > 0 || origin === "product") ? ["product" as PriceTableOrigin] : []),
        ...(origin === "calculated" ? ["calculated" as PriceTableOrigin] : []),
        ...(origin === "imported" ? ["imported" as PriceTableOrigin] : []),
    ];
    const originOptions: Array<SelectOption> = originKeys.map((key) => ({ value: key, label: t(ORIGIN_LABELS[key]) }));
    const nameOf = (entry: (typeof linkable)[number]): string => {
        const app = stateOf(entry.provider)?.label;
        return `${entry.label ?? entry.key}${app ? ` · ${app}` : ""}`;
    };
    const referenceOptions: Array<SelectOption> = linkable.map((entry) => ({ value: entryRef(entry), label: nameOf(entry) }));
    const byProduct = origin === "product";
    const shownTiers = byProduct ? productTiers : resolved.tiers ?? [];
    const allLinked = tiers.length > 0 && tiers.every((tier) => tier.linked);
    const canLink = hasReference && !byProduct;

    return (
        <Stack spacing={1.5} className={styles.root}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                <Text variant="body" color="muted">
                    <T>Price per</T>{unit ? ` ${unit}` : ""}
                </Text>
                {/* Only a choice where there is one. */}
                {originOptions.length > 1 && (
                    <Select size="small" className={styles.origin} label={<T>Origin</T>} value={origin} options={originOptions}
                        onValueChange={(next) => { if (next) setOrigin(next as PriceTableOrigin); }} />
                )}
                {/* Two apps provide a price: which one the tiers follow and are compared with. */}
                {referenceOptions.length > 1 && (
                    <Select size="small" className={styles.origin} label={<T>Provided price</T>} value={reference ? entryRef(reference) : ""} options={referenceOptions}
                        onValueChange={(next) => { if (next) write({ sourceRef: next }); }} />
                )}
                <TextField size="small" className={styles.grow} label={<T>Note</T>} value={table.note ?? ""} onValueChange={(next) => write({ note: next || undefined })} />
            </Stack>
            {byProduct && <Alert severity="info" variant="outlined"><T>The product's tiers price this variant.</T></Alert>}
            {resolved.unresolved > 0 && (
                <Alert severity="warning" variant="outlined">
                    <T>The provided price the linked tiers follow is gone. They keep the price they were linked with. Link them again or set them by hand.</T>
                </Alert>
            )}
            {priceless.map((entry) => (
                <Alert key={entryRef(entry)} severity="warning" variant="outlined">
                    <T replace={{ "$source$": entry.label ?? entry.key }}>$source$ gives no price.</T>
                    {(entry.messages ?? []).map((message, index) => <div key={index}>{message}</div>)}
                </Alert>
            ))}

            {/* A grid, not a table: in a narrow container the provided price of a tier moves to a line of its own. */}
            <div className={styles.tierEditor}>
                <div className={styles.tiers} data-plain={hasReference ? undefined : ""}>
                    <Text variant="label" color="muted"><T>From quantity</T></Text>
                    <Text variant="label" color="muted"><T>Unit price</T></Text>
                    {hasReference && (
                        <span>
                            {canLink && tiers.length > 0 && (
                                <Tooltip title={allLinked ? <T>Set all tiers by hand again</T> : <T>Let all tiers follow the provided price</T>}>
                                    <IconButton size="small" className={allLinked ? styles.linked : undefined} onClick={() => setLinks("all", !allLinked)}>
                                        <Icon name="link" size="md" />
                                    </IconButton>
                                </Tooltip>
                            )}
                        </span>
                    )}
                    <span />
                    {hasReference && (
                        <Stack direction="row" spacing={0.5} alignItems="center" className={styles.tierReference}>
                            <Text variant="label" color="muted">{referenceName ?? <T>Provided price</T>}</Text>
                            {/* The record behind the provided price (a calculation result): only a stored entry names one. */}
                            {reference?.providerRef && (
                                <Tooltip title={<T>Open source</T>}>
                                    <IconButton size="small" onClick={() => openRecord(reference.providerRef!)}><Icon name="open_in_new" size="md" /></IconButton>
                                </Tooltip>
                            )}
                            {computing && <CircularProgress size={14} />}
                        </Stack>
                    )}

                    {shownTiers.map((tier, index) => {
                        // Against the provided tier that applies at this quantity.
                        const comparison = hasReference ? compareTier(tier, referenceTiers) : undefined;
                        const linked = !byProduct && tier.linked === true;
                        // A linked tier without a provided tier keeps the price it was linked with.
                        const following = linked && Boolean(selectTier(referenceTiers, tier.qty));
                        // A linked tier sells at the provided price: nothing to compare, only the tier it takes when it is another quantity.
                        const showComparison = comparison && !linked;
                        return (
                            <Fragment key={index}>
                                {byProduct ? <Text variant="body" color="muted">{tier.qty}</Text> : (
                                    <TextField size="small" type="number" min={1} className={styles.qtyInput}
                                        value={String(tier.qty)} onValueChange={(next) => updateTier(index, { qty: Number(next) })} onBlur={() => write({ tiers: cleanTiers(tiers) })} />
                                )}
                                {byProduct ? <Text variant="body" color="muted">{formatMoney(tier.price)}</Text> : linked ? (
                                    <Text variant="body" color={following ? undefined : "muted"} className={following ? styles.linked : undefined}>
                                        {formatMoney(tier.price)}
                                        {following && comparison && !comparison.exact ? ` (≥ ${comparison.tier.qty})` : ""}
                                    </Text>
                                ) : (
                                    <TextField size="small" type="number" step={0.01} className={styles.priceInput} endAdornment={currencySign(tier.price?.unit)}
                                        value={String(amountOf(tier.price) ?? "")} onValueChange={(next) => updateTier(index, { price: eur(Number(next)) })} />
                                )}
                                {hasReference && (
                                    <span>
                                        {canLink && (
                                            <Tooltip title={linked ? <T>Follows the provided price. Click to set this tier by hand again.</T> : <T>Follow the provided price: this tier always sells at it.</T>}>
                                                <IconButton size="small" className={linked ? styles.linked : undefined} onClick={() => setLinks([index], !linked)}>
                                                    <Icon name={linked ? "link" : "link_off"} size="md" />
                                                </IconButton>
                                            </Tooltip>
                                        )}
                                    </span>
                                )}
                                <span>
                                    {!byProduct && <IconButton size="small" onClick={() => removeTier(index)}><Icon name="delete" size="md" /></IconButton>}
                                </span>
                                {hasReference && (showComparison ? (
                                    <Stack direction="row" spacing={0.5} alignItems="center" flexWrap="wrap" className={styles.tierReference}>
                                        {comparison.exact ? <Text variant="body" color="muted">{formatMoney(comparison.tier.price)}</Text> : (
                                            // No provided tier of this very quantity: the one that applies.
                                            <Tooltip title={<T>The provided price has no tier of this quantity. This is its tier that applies here.</T>}>
                                                <Text variant="body" color="muted">{formatMoney(comparison.tier.price)} (≥ {comparison.tier.qty})</Text>
                                            </Tooltip>
                                        )}
                                        {comparison.deviationPercent !== undefined && <DeviationChip deviationPercent={comparison.deviationPercent} />}
                                    </Stack>
                                ) : <span className={styles.tierReferenceEmpty} />)}
                            </Fragment>
                        );
                    })}

                    {!byProduct && (
                        <div className={styles.tierDraft} onBlur={leaveDraftRow}>
                            <TextField size="small" type="number" className={styles.qtyInput} placeholder={t("Qty")}
                                value={draft.qty} onValueChange={(next) => setDraft({ ...draft, qty: next })} />
                            {/* Left empty, the tier follows the provided price. */}
                            <TextField size="small" className={styles.priceInput} placeholder={hasReference ? t("follows") : "0,00"} endAdornment={currencySign(undefined)}
                                value={draft.price} onValueChange={(next) => setDraft({ ...draft, price: next })}
                                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addTier(); } }} />
                            <IconButton size="small" onClick={addTier} disabled={!draftTier}><Icon name="add" size="md" /></IconButton>
                        </div>
                    )}
                </div>
            </div>

            {/* Only the record's own provided prices price it: a record compared with its article's has no price without tiers. */}
            {linkableEntries(ownEntries, ranking).length > 0 && tiers.length === 0 && !byProduct && (
                <Alert severity="info" variant="outlined"><T>No set tiers: the article is priced by its provided price.</T></Alert>
            )}
        </Stack>
    );
}
