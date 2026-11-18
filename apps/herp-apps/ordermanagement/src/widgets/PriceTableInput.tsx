import { useEffect, useMemo, useState } from "react";
import { Alert, Box, Button, CircularProgress, Divider, FormControl, IconButton, InputLabel, MenuItem, Select, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { T, useConfiguration, useFormAllFields, useFormField, useFormInitialValues, useFormSchema, type InputWidgetProps } from "herp-widget";
import { contentTypeOf, enumerationItemLabel, isHidOfType } from "herp-types";
import type { EnumerationItemsHolder } from "herp-types";
import { calculatedFromResponse, deviationPercent, type ProviderBasis, type ProviderConfiguration, type ProviderMessage, type ProviderTarget } from "../pricing/provider.js";
import { eur, type PriceTable, type PriceTableOrigin, type PriceTier } from "../pricing/types.js";
import CalculatedPriceView, { DeviationChip } from "./CalculatedPriceView.js";
import { amountOf, BASIS_LABELS, cleanTiers, documentOfFields, formatMoney, hidOf, recordOfFields } from "./priceFormat.js";
import { useProvider } from "./useProvider.js";

/**
 * @file The price table input widget. It edits the tiers of an article's price table and shows
 * where they come from (manual, the product's table, a calculation or an import).
 */

type Props = InputWidgetProps<PriceTable | null, ProviderConfiguration>;

const ORIGIN_LABELS: Record<PriceTableOrigin, string> = { manual: "Manual", product: "Product price table", calculated: "Calculated", imported: "Imported" };
const VARIANT_TYPE = contentTypeOf("masterdata", "productVariant");
const PRODUCT_TYPE = contentTypeOf("masterdata", "product");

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

/**
 * The record the table belongs to, as the provider wants it: product, variant, customer, values —
 * and the record as the form holds it right now, so what was just picked counts before saving.
 */
function targetOfForm(initial: Record<string, unknown>, fields: { product?: unknown; variant?: unknown; customer?: unknown; variationValues?: unknown; specificationValues?: unknown }, record: Record<string, unknown>, variantForm: boolean): ProviderTarget {
    const hid = hidOf(initial._hid);
    const isProduct = isHidOfType(hid, PRODUCT_TYPE);
    // A variant not saved yet has no hid: the form's shape says what it is, so the attributes
    // typed into a new variant reach the provider as well.
    const isVariant = isHidOfType(hid, VARIANT_TYPE) || (!hid && variantForm);
    return {
        hid,
        product: isProduct ? hid : hidOf(fields.product),
        variant: isVariant ? hid : hidOf(fields.variant),
        customer: hidOf(fields.customer),
        variationValues: isVariant && fields.variationValues && typeof fields.variationValues === "object" ? fields.variationValues as Record<string, unknown> : undefined,
        specificationValues: isVariant && fields.specificationValues && typeof fields.specificationValues === "object" ? fields.specificationValues as Record<string, unknown> : undefined,
        record,
    };
}

/**
 * The price table of an article: its tiers (per unit of the article) and where they come from.
 *
 * The origin is the article's source field, offered situationally like the position's chooser:
 * "Manual" (own tiers), "Product price table" (a variant without tiers of its own, priced by the
 * product's — shown read-only, enabled only when the product has tiers), "Calculated" (linked:
 * the set tiers follow the calculation on every run; offered when a calculation is available)
 * and "Imported" (kept when the integrator set it). With more than one calculation available
 * (the variant's own and the product's) a second select names the one to compute with — for a
 * linked table and for a manual one compared with the calculation alike. Editing a tier makes the
 * table manual. Without a provider it is a plain tier editor.
 */
export default function PriceTableInput(props: Props) {
    const { value, onChange, path } = props;
    const table: PriceTable = value ?? {};
    const tiers = useMemo(() => table.tiers ?? [], [table.tiers]);
    const origin: PriceTableOrigin = table.origin ?? "manual";
    const initialValues = useFormInitialValues();
    const product = useFormField("product");
    const variant = useFormField("variant");
    const customer = useFormField("customer");
    const allFields = useFormAllFields();
    const schema = useFormSchema() as unknown as Record<string, unknown>;
    const unitField = useFormField("unit");
    const unit = articleUnit(schema, { unit: unitField?.value, variant: variant?.value, product: product?.value });
    const provider = useProvider(props.widget?.configuration);
    const [messages, setMessages] = useState<Array<ProviderMessage>>([]);
    const [draft, setDraft] = useState<{ qty: string; price: string }>({ qty: "", price: "" });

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
        if (next.tiers && next.calculated?.tiers) {
            next.deviationPercent = deviationPercent(next.tiers, next.calculated.tiers);
        }
        onChange(next, path);
    };

    // Editing a tier makes the table the article's own, manual one — a linked table unlinks, a
    // variant priced by its product gets tiers of its own.
    const linked = origin === "calculated";
    const editTiers = (next: Array<PriceTier>) => write({ tiers: next, ...(linked || origin === "product" ? { origin: "manual" as PriceTableOrigin } : {}) });
    const updateTier = (index: number, patch: Partial<PriceTier>) => {
        editTiers(tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)));
    };
    const removeTier = (index: number) => editTiers(tiers.filter((_, i) => i !== index));
    const addTier = () => {
        const qty = Number(draft.qty);
        const price = Number(draft.price.replace(",", "."));
        if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price)) return;
        editTiers(cleanTiers([...tiers.filter((tier) => tier.qty !== qty), { qty, price: eur(price) }]));
        setDraft({ qty: "", price: "" });
    };
    // The calculated tiers next to the set ones: the price of the same quantity, its deviation,
    // and the calculated quantities the set tiers do not cover yet.
    const calculatedTiers = table.calculated?.tiers ?? [];
    const hasCalculated = calculatedTiers.length > 0;
    const calculatedFor = (qty: number): PriceTier["price"] | undefined => calculatedTiers.find((entry) => entry.qty === qty)?.price;
    const tierDeviation = (tier: PriceTier): number | undefined => {
        const match = calculatedTiers.find((entry) => entry.qty === tier.qty);
        return match ? deviationPercent([tier], [match]) : undefined;
    };
    const calculatedOnly = calculatedTiers.filter((entry) => !tiers.some((tier) => tier.qty === entry.qty));

    // Attribute documents composed from the leaf states: the document states above them are not
    // updated when the user types, so reading them would send the values as loaded.
    const target = () => targetOfForm(initialValues ?? {}, {
        product: product?.value, variant: variant?.value, customer: customer?.value,
        variationValues: documentOfFields(allFields, "variationValues"), specificationValues: documentOfFields(allFields, "specificationValues"),
    }, recordOfFields(allFields), variantForm);

    // The calculations the provider could compute this article with (the variant's own, the
    // product's), asked once per target; every answer refreshes the list.
    const [available, setAvailable] = useState<Array<ProviderBasis>>([]);
    const targetKey = `${hidOf(initialValues?._hid) ?? ""}|${hidOf(product?.value) ?? ""}|${hidOf(variant?.value) ?? ""}`;
    useEffect(() => {
        if (!provider.provider) return;
        const probe = target();
        if (!(probe.product || probe.variant)) return;
        let current = true;
        provider.call({ target: probe, probe: true }).then((response) => {
            if (current && response?.available) setAvailable(response.available);
        });
        return () => { current = false; };
    }, [targetKey, provider.provider]); // eslint-disable-line react-hooks/exhaustive-deps

    // Computes with the table's chosen source (else the provider's own pick); `patch` rides along
    // into the same write, so choosing a source and computing with it is one change. A linked
    // table takes the calculated tiers over.
    const calculate = async (source: string | undefined = table.sourceRef, patch: Partial<PriceTable> = {}) => {
        const quantities = tiers.map((tier) => tier.qty).filter((qty) => qty > 0);
        const response = await provider.call({
            target: target(),
            quantities: quantities.length > 0 ? quantities : undefined,
            existing: table.calculated ? { providerRef: table.calculated.providerRef, inputHash: table.calculated.inputHash } : undefined,
            calculation: source,
        });
        if (!response) return;
        // An unchanged answer computed nothing: the messages of the last run stay as they are.
        if (!response.unchanged) setMessages(response.messages);
        if (response.available) setAvailable(response.available);
        const follow = (patch.origin ?? origin) === "calculated";
        // Nothing moved since the last run: the stored tiers stand, the provider computed nothing.
        if (response.unchanged && table.calculated?.tiers?.length) {
            const tiersPatch = follow ? { tiers: cleanTiers(table.calculated.tiers), deviationPercent: 0 } : {};
            if (Object.keys(patch).length > 0 || follow) write({ ...patch, ...tiersPatch });
            return;
        }
        const calculated = calculatedFromResponse(response);
        write({ ...patch, calculated, ...(follow && (calculated.tiers?.length ?? 0) > 0 ? { tiers: cleanTiers(calculated.tiers), deviationPercent: 0 } : {}) });
    };

    // The origin as the source field: choosing "product" drops the own tiers, "calculated" links
    // and computes right away (the stored calculated tiers when there are some and nothing moved).
    const setOrigin = async (next: PriceTableOrigin) => {
        if (next === "product") {
            write({ origin: "product", tiers: [], deviationPercent: undefined });
        } else if (next === "calculated") {
            await calculate(table.sourceRef, { origin: "calculated" });
        } else {
            write({ origin: next });
        }
    };
    const setSource = async (ref: string) => {
        await calculate(ref || undefined, { sourceRef: ref || undefined });
    };
    const originOptions: Array<{ key: PriceTableOrigin; disabled?: boolean; hint?: string }> = [
        { key: "manual" },
        ...(variantForm ? [{ key: "product" as PriceTableOrigin, disabled: productTiers.length === 0, hint: productTiers.length === 0 ? "The product has no price table; set tiers here or calculate." : undefined }] : []),
        ...(provider.provider && (available.length > 0 || origin === "calculated") ? [{ key: "calculated" as PriceTableOrigin }] : []),
        ...(origin === "imported" ? [{ key: "imported" as PriceTableOrigin }] : []),
    ];
    const chooseCalculation = provider.provider && available.length > 1 && (origin === "manual" || origin === "calculated");
    const byProduct = origin === "product";
    const shownTiers = byProduct ? productTiers : tiers;

    return (
        <>
            <Stack spacing={1.5} sx={{ mt: 1 }}>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                    <Typography variant="body2" color="text.secondary" sx={{ minWidth: 120 }}>
                        <T>Price per</T>{unit ? ` ${unit}` : ""}
                    </Typography>
                    <FormControl size="small" sx={{ minWidth: 180 }}>
                        <InputLabel><T>Origin</T></InputLabel>
                        <Select label="Origin" value={origin} onChange={(event) => { void setOrigin(event.target.value as PriceTableOrigin); }} disabled={provider.busy}>
                            {originOptions.map((option) => (
                                <MenuItem key={option.key} value={option.key} disabled={option.disabled}>
                                    <Tooltip title={option.hint ? <T>{option.hint}</T> : ""}><span><T>{ORIGIN_LABELS[option.key]}</T></span></Tooltip>
                                </MenuItem>
                            ))}
                        </Select>
                    </FormControl>
                    {chooseCalculation && (
                        <FormControl size="small" sx={{ minWidth: 200 }}>
                            <InputLabel><T>Calculation</T></InputLabel>
                            <Select label="Calculation" value={table.sourceRef ?? ""} onChange={(event) => { void setSource(String(event.target.value)); }} disabled={provider.busy}>
                                <MenuItem value=""><T>Automatic</T></MenuItem>
                                {available.map((basis) => (
                                    <MenuItem key={basis.ref} value={basis.ref}><T>{BASIS_LABELS[basis.level]}</T>{basis.label ? ` ${basis.label}` : ""}</MenuItem>
                                ))}
                            </Select>
                        </FormControl>
                    )}
                    <TextField size="small" label={<T>Note</T>} value={table.note ?? ""} onChange={(event) => write({ note: event.target.value || undefined })} sx={{ flexGrow: 1, minWidth: 160 }} />
                </Stack>
                {byProduct && <Alert severity="info" variant="outlined" sx={{ py: 0 }}><T>The product's tiers price this variant.</T></Alert>}

                <Table size="small" sx={{ "& .take-over": { opacity: 0, transition: "opacity 150ms" }, "& tr:hover .take-over": { opacity: 1 } }}>
                    <TableHead>
                        <TableRow>
                            <TableCell><T>From quantity</T></TableCell>
                            <TableCell><T>Unit price</T></TableCell>
                            {hasCalculated && <TableCell><T>Calculated</T></TableCell>}
                            <TableCell sx={{ width: 48 }} />
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {shownTiers.map((tier, index) => (
                            <TableRow key={index} sx={byProduct ? { "& td": { color: "text.secondary" } } : undefined}>
                                <TableCell>
                                    {byProduct ? tier.qty : (
                                        <TextField size="small" type="number" value={tier.qty} onChange={(event) => updateTier(index, { qty: Number(event.target.value) })} onBlur={() => write({ tiers: cleanTiers(tiers) })} inputProps={{ min: 1 }} sx={{ width: 120 }} />
                                    )}
                                </TableCell>
                                <TableCell>
                                    {byProduct ? formatMoney(tier.price) : (
                                        <TextField size="small" type="number" value={amountOf(tier.price) ?? ""} onChange={(event) => updateTier(index, { price: eur(Number(event.target.value)) })} inputProps={{ step: 0.01 }} sx={{ width: 160 }} />
                                    )}
                                </TableCell>
                                {hasCalculated && (
                                    <TableCell>
                                        {calculatedFor(tier.qty) ? (
                                            <Stack direction="row" spacing={0.5} alignItems="center">
                                                <span>{formatMoney(calculatedFor(tier.qty))}</span>
                                                {tierDeviation(tier) !== undefined && <DeviationChip deviationPercent={tierDeviation(tier) as number} />}
                                                {!byProduct && (
                                                    <Tooltip title={<T>Take over the calculated price</T>}>
                                                        <IconButton className="take-over" size="small" onClick={() => updateTier(index, { price: calculatedFor(tier.qty) })}><ArrowBackIcon fontSize="small" /></IconButton>
                                                    </Tooltip>
                                                )}
                                            </Stack>
                                        ) : "–"}
                                    </TableCell>
                                )}
                                <TableCell>{!byProduct && <IconButton size="small" onClick={() => removeTier(index)}><DeleteIcon fontSize="small" /></IconButton>}</TableCell>
                            </TableRow>
                        ))}
                        {!byProduct && calculatedOnly.map((tier) => (
                            <TableRow key={`calc-${tier.qty}`} sx={{ "& td": { color: "text.secondary" } }}>
                                <TableCell>{tier.qty}</TableCell>
                                <TableCell><T>not set</T></TableCell>
                                <TableCell>
                                    <Stack direction="row" spacing={0.5} alignItems="center">
                                        <span>{formatMoney(tier.price)}</span>
                                        <Tooltip title={<T>Add this tier with the calculated price</T>}>
                                            <IconButton className="take-over" size="small" onClick={() => editTiers(cleanTiers([...tiers, { qty: tier.qty, price: tier.price }]))}><ArrowBackIcon fontSize="small" /></IconButton>
                                        </Tooltip>
                                    </Stack>
                                </TableCell>
                                <TableCell />
                            </TableRow>
                        ))}
                        <TableRow>
                            <TableCell><TextField size="small" type="number" placeholder="Qty" value={draft.qty} onChange={(event) => setDraft({ ...draft, qty: event.target.value })} sx={{ width: 120 }} /></TableCell>
                            <TableCell><TextField size="small" placeholder="0,00" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addTier(); } }} sx={{ width: 160 }} /></TableCell>
                            {hasCalculated && <TableCell />}
                            <TableCell><IconButton size="small" onClick={addTier} disabled={!draft.qty || !draft.price}><AddIcon fontSize="small" /></IconButton></TableCell>
                        </TableRow>
                    </TableBody>
                </Table>

                {provider.provider && (
                    <>
                        <Divider />
                        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                            <Typography variant="subtitle2"><T>Calculated tiers</T></Typography>
                            <Box flexGrow={1} />
                            <Button size="small" variant="outlined" onClick={() => calculate()} disabled={provider.busy} startIcon={provider.busy ? <CircularProgress size={14} /> : undefined}><T>Calculate</T></Button>
                        </Box>
                        {tiers.length === 0 && !byProduct && table.calculated?.tiers?.length ? (
                            <Alert severity="info" variant="outlined" sx={{ py: 0 }}><T>No set tiers: the article is priced by the calculated tiers.</T></Alert>
                        ) : null}
                        {provider.error && <Alert severity="error" variant="outlined">{provider.error}</Alert>}
                        <CalculatedPriceView calculated={table.calculated} compareWith={tiers} deviationPercent={table.deviationPercent} messages={messages} hideTiers />
                    </>
                )}
            </Stack>
        </>
    );
}
