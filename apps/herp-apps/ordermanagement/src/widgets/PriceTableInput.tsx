import { useMemo, useState } from "react";
import type * as React from "react";
import { Alert, Icon, IconButton, Select, Stack, Table, TableBody, TableCell, TableHead, TableRow, Text, TextField, type SelectOption } from "herp-ui";
import { T, useConfiguration, useFormField, useFormInitialValues, useFormSchema, useT, type InputWidgetProps } from "herp-widget";
import { enumerationItemLabel } from "herp-types";
import type { EnumerationItemsHolder } from "herp-types";
import { deviationPercent, tierOfDraft } from "../pricing/tiers.js";
import { eur, type CalculatedPrice, type PriceTable, type PriceTableOrigin, type PriceTier } from "../pricing/types.js";
import { DeviationChip } from "./CalculatedPriceView.js";
import { amountOf, cleanTiers, formatMoney, hidOf } from "./priceFormat.js";
import styles from "./price.module.css";

/**
 * @file The `priceTableInput` widget. It edits the tiers of an article's price table and says
 * where they come from (manual, the product's table, a calculation or an import). The calculated
 * price in the neighbour field is shown next to the set tiers, read-only.
 */

type Props = InputWidgetProps<PriceTable | null>;

const ORIGIN_LABELS: Record<PriceTableOrigin, string> = { manual: "Manual", product: "Product price table", calculated: "Calculated", imported: "Imported" };
/** The field next to the price table that holds what another app computed for the article. */
const CALCULATED_FIELD = "calculatedPrice";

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
 * The price table of an article: its tiers (per unit of the article) and where they come from.
 *
 * The origin is offered as the data allows: "Manual" (own tiers), "Product price table" (a variant
 * without tiers of its own, priced by the product's and shown read-only, offered when the product
 * has tiers). "Calculated" and "Imported" are set by other apps and only kept here. Editing a tier
 * makes the table manual.
 */
export default function PriceTableInput(props: Props) {
    const { value, onChange, path } = props;
    const t = useT();
    const table: PriceTable = value ?? {};
    const tiers = useMemo(() => table.tiers ?? [], [table.tiers]);
    const origin: PriceTableOrigin = table.origin ?? "manual";
    const initialValues = useFormInitialValues();
    const product = useFormField("product");
    const variant = useFormField("variant");
    const schema = useFormSchema() as unknown as Record<string, unknown>;
    const unitField = useFormField("unit");
    const unit = articleUnit(schema, { unit: unitField?.value, variant: variant?.value, product: product?.value });
    const [draft, setDraft] = useState<{ qty: string; price: string }>({ qty: "", price: "" });

    // The calculated price sits next to the table. The form's value when the form renders the
    // field, else the one of the record as it was opened.
    const calculatedPath = [...path.slice(0, -1), CALCULATED_FIELD];
    const calculatedField = useFormField(calculatedPath.join("."));
    const calculated = (calculatedField ? calculatedField.value : valueAt(initialValues, calculatedPath)) as CalculatedPrice | null | undefined;
    const calculatedTiers = useMemo(() => cleanTiers(calculated?.tiers), [calculated?.tiers]);
    const hasCalculated = calculatedTiers.length > 0;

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

    const write = (patch: Partial<PriceTable>) => {
        const next: PriceTable = { ...table, ...patch };
        if (next.tiers && hasCalculated) {
            next.deviationPercent = deviationPercent(next.tiers, calculatedTiers);
        }
        onChange(next, path);
    };

    // Editing a tier makes the table the article's own, manual one: a table linked to a
    // calculation unlinks, a variant priced by its product gets tiers of its own.
    const editTiers = (next: Array<PriceTier>) => write({ tiers: next, ...(origin === "calculated" || origin === "product" ? { origin: "manual" as PriceTableOrigin } : {}) });
    const updateTier = (index: number, patch: Partial<PriceTier>) => {
        editTiers(tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)));
    };
    const removeTier = (index: number) => editTiers(tiers.filter((_, i) => i !== index));
    // The typed row becomes a tier with "+", with Enter and when the row is left. So a row that
    // was typed and then saved without "+" is not lost.
    const addTier = () => {
        const tier = tierOfDraft(draft);
        if (!tier) return;
        editTiers(cleanTiers([...tiers.filter((entry) => entry.qty !== tier.qty), tier]));
        setDraft({ qty: "", price: "" });
    };
    const leaveDraftRow = (event: React.FocusEvent<HTMLTableRowElement>) => {
        // Moving between the two inputs of the row is not leaving it.
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        addTier();
    };
    const calculatedFor = (qty: number): PriceTier | undefined => calculatedTiers.find((entry) => entry.qty === qty);
    const tierDeviation = (tier: PriceTier): number | undefined => {
        const match = calculatedFor(tier.qty);
        return match ? deviationPercent([tier], [match]) : undefined;
    };

    const setOrigin = (next: PriceTableOrigin) => {
        if (next === "product") {
            write({ origin: "product", tiers: [], deviationPercent: undefined });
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
    const byProduct = origin === "product";
    const shownTiers = byProduct ? productTiers : tiers;

    return (
        <Stack spacing={1.5} className={styles.root}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                <Text variant="body" color="muted">
                    <T>Price per</T>{unit ? ` ${unit}` : ""}
                </Text>
                <Select size="small" className={styles.origin} label={<T>Origin</T>} value={origin} options={originOptions}
                    onValueChange={(next) => { if (next) setOrigin(next as PriceTableOrigin); }} />
                <TextField size="small" className={styles.grow} label={<T>Note</T>} value={table.note ?? ""} onValueChange={(next) => write({ note: next || undefined })} />
            </Stack>
            {byProduct && <Alert severity="info" variant="outlined"><T>The product's tiers price this variant.</T></Alert>}

            <Table size="small">
                <TableHead>
                    <TableRow>
                        <TableCell><T>From quantity</T></TableCell>
                        <TableCell><T>Unit price</T></TableCell>
                        {hasCalculated && <TableCell><T>Calculated</T></TableCell>}
                        <TableCell className={styles.actionCell} />
                    </TableRow>
                </TableHead>
                <TableBody>
                    {shownTiers.map((tier, index) => {
                        const match = calculatedFor(tier.qty);
                        const deviation = tierDeviation(tier);
                        return (
                            <TableRow key={index} className={byProduct ? styles.muted : undefined}>
                                <TableCell>
                                    {byProduct ? tier.qty : (
                                        <TextField size="small" type="number" min={1} className={styles.qtyInput}
                                            value={String(tier.qty)} onValueChange={(next) => updateTier(index, { qty: Number(next) })} onBlur={() => write({ tiers: cleanTiers(tiers) })} />
                                    )}
                                </TableCell>
                                <TableCell>
                                    {byProduct ? formatMoney(tier.price) : (
                                        <TextField size="small" type="number" step={0.01} className={styles.priceInput}
                                            value={String(amountOf(tier.price) ?? "")} onValueChange={(next) => updateTier(index, { price: eur(Number(next)) })} />
                                    )}
                                </TableCell>
                                {hasCalculated && (
                                    <TableCell>
                                        {match ? (
                                            <Stack direction="row" spacing={0.5} alignItems="center">
                                                <span>{formatMoney(match.price)}</span>
                                                {deviation !== undefined && <DeviationChip deviationPercent={deviation} />}
                                            </Stack>
                                        ) : "–"}
                                    </TableCell>
                                )}
                                <TableCell>
                                    {!byProduct && <IconButton size="small" onClick={() => removeTier(index)}><Icon name="delete" size="md" /></IconButton>}
                                </TableCell>
                            </TableRow>
                        );
                    })}
                    <TableRow onBlur={leaveDraftRow}>
                        <TableCell>
                            <TextField size="small" type="number" className={styles.qtyInput} placeholder={t("Qty")}
                                value={draft.qty} onValueChange={(next) => setDraft({ ...draft, qty: next })} />
                        </TableCell>
                        <TableCell>
                            <TextField size="small" className={styles.priceInput} placeholder="0,00"
                                value={draft.price} onValueChange={(next) => setDraft({ ...draft, price: next })}
                                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addTier(); } }} />
                        </TableCell>
                        {hasCalculated && <TableCell />}
                        <TableCell>
                            <IconButton size="small" onClick={addTier} disabled={!tierOfDraft(draft)}><Icon name="add" size="md" /></IconButton>
                        </TableCell>
                    </TableRow>
                </TableBody>
            </Table>

            {hasCalculated && tiers.length === 0 && !byProduct && (
                <Alert severity="info" variant="outlined"><T>No set tiers: the article is priced by the calculated tiers.</T></Alert>
            )}
        </Stack>
    );
}
