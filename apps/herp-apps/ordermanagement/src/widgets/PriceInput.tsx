import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import {
    Alert, Box, Button, Checkbox, Chip, CircularProgress, Divider, FormControlLabel, FormHelperText, Radio, RadioGroup, Stack, TextField, Typography,
} from "@mui/material";
import { T, useAppApi, useFormActions, useFormAllFields, useFormField, useFormInitialValues, type InputWidgetProps } from "herp-widget";
import { calculatedFromResponse, type ProviderBasis, type ProviderConfiguration, type ProviderMessage, type ProviderTarget } from "../pricing/provider.js";
import type { CalculatedPrice, PriceCandidate, PriceChoice, PriceDocument, PriceSource, PriceTier, ResolveRequest, ResolveResult } from "../pricing/types.js";
import { amountOf, BASIS_LABELS, documentOfFields, formatMoney, formatSignedMoney, hidOf, recordOfFields, sourceLabel } from "./priceFormat.js";
import { useProvider } from "./useProvider.js";

export interface PriceWidgetConfiguration extends ProviderConfiguration {
    appName?: string;
}

type Props = InputWidgetProps<PriceDocument | null, PriceWidgetConfiguration>;
type Resolved = ResolveResult & { warnings?: Array<string> };

const DEFAULT_APP = "ordermanagement.herp.app";
const AUTOMATIC = "automatic";
const MANUAL: PriceSource = "manual";
/** Selection prefix for a provider source the position has no computation for yet. */
const COMPUTE = "compute:";
/** How long the form may keep changing before the tier price follows. */
const LIVE_DELAY_MS = 400;

function candidateKey(source: PriceSource, sourceRef?: string): string {
    return `${source}:${sourceRef ?? ""}`;
}

/** A candidate's name in the chooser: the source, with the calculation it was computed from. */
function candidateLabel(candidate: Pick<PriceCandidate, "source" | "basis">): ReactElement {
    return <><T>{sourceLabel(candidate.source, candidate.basis)}</T>{candidate.basis?.label ? ` ${candidate.basis.label}` : ""}</>;
}

/**
 * The provider's sources the position has no computation for: every available basis that no
 * candidate carries yet. Picking one computes it before the price is resolved with it.
 */
function computable(available: ReadonlyArray<ProviderBasis>, candidates: ReadonlyArray<PriceCandidate>): Array<ProviderBasis> {
    return available.filter((basis) => !candidates.some((candidate) => candidate.source === "calculated" && candidate.sourceRef === basis.ref));
}

/** The choice that keeps the frozen source: only a click in the widget changes it. */
function choiceOf(price: PriceDocument | null | undefined): PriceChoice | undefined {
    if (!price?.manual || !price.source) return undefined;
    return {
        source: price.source,
        sourceRef: price.sourceRef,
        optionalRules: price.rulesApplied?.map((rule) => rule.rule) ?? [],
        manualUnitPrice: price.source === MANUAL ? price.unitPrice?.amount : undefined,
        note: price.note,
    };
}

/** The tiers of the frozen price's source in one line, the tier the quantity reached in bold. */
function SourceTiers(props: { tiers: ReadonlyArray<PriceTier>; tierQty?: number }) {
    const { tiers, tierQty } = props;
    return (
        <Typography variant="body2" color="text.secondary" component="div">
            {tiers.map((tier, index) => (
                <Box key={tier.qty} component="span" sx={{ fontWeight: tier.qty === tierQty ? "bold" : undefined, color: tier.qty === tierQty ? "text.primary" : undefined }}>
                    {index > 0 ? " · " : ""}≥ {tier.qty}: {formatMoney(tier.price)}
                </Box>
            ))}
        </Typography>
    );
}

/**
 * The frozen price as a compact summary (also used by the display widget). With `sourceTiers`
 * the table the price was taken from can be unfolded next to the source chip — a table source
 * only, a manual or computed price has no table behind it here.
 */
export function PriceSummary(props: { price: PriceDocument | null | undefined; sourceTiers?: () => Promise<Array<PriceTier> | undefined> }) {
    const { price, sourceTiers } = props;
    const [tiers, setTiers] = useState<Array<PriceTier> | null | undefined>(undefined);
    const [open, setOpen] = useState(false);
    const sourceKey = `${price?.source ?? ""}:${price?.sourceRef ?? ""}`;
    // Another source: what was unfolded belongs to the previous one.
    useEffect(() => { setTiers(undefined); setOpen(false); }, [sourceKey]);
    if (!price?.unitPrice) {
        return <Typography variant="body2" color="text.secondary"><T>No price resolved yet</T></Typography>;
    }
    const unfoldable = Boolean(sourceTiers) && price.source !== MANUAL && price.source !== "calculated";
    const toggle = async () => {
        if (open) { setOpen(false); return; }
        setOpen(true);
        if (tiers === undefined && sourceTiers) setTiers((await sourceTiers()) ?? null);
    };
    return (
        <Stack spacing={0.5}>
            {/* The position's total up front; the unit price (per one unit of the article) below it. */}
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                <Typography variant="h6">{formatMoney(price.totalPrice)}</Typography>
                <Chip size="small" label={<T>{sourceLabel(price.source, price.basis)}</T>} color={price.manual ? "warning" : "default"}
                    onClick={unfoldable ? toggle : undefined} />
                {price.basis?.label && <Chip size="small" variant="outlined" label={price.basis.label} />}
                {price.tierQty !== undefined && <Chip size="small" variant="outlined" label={`≥ ${price.tierQty}`} onClick={unfoldable ? toggle : undefined} />}
            </Stack>
            {open && (tiers === undefined
                ? <CircularProgress size={14} />
                : tiers && tiers.length > 0
                    ? <SourceTiers tiers={tiers} tierQty={price.tierQty} />
                    : <Typography variant="body2" color="text.secondary"><T>The source's tiers are not available.</T></Typography>)}
            <Typography variant="body2" color="text.secondary">
                <T>Unit price</T>: {formatMoney(price.unitPrice)}
                {price.rulesApplied?.length > 0 && <> · <T>List unit price</T>: {formatMoney(price.listUnitPrice)}</>}
            </Typography>
            {price.rulesApplied?.length > 0 && (
                <Typography variant="body2" color="text.secondary">
                    <T>Rules applied</T>: {price.rulesApplied.map((rule) => `${rule.label} (${formatSignedMoney(rule.amount)})`).join(", ")}
                </Typography>
            )}
            {price.note && <Typography variant="body2"><T>Note</T>: {price.note}</Typography>}
        </Stack>
    );
}

/**
 * The price of an order position, framed like every other document field.
 *
 * The source (which table, or a manual price) changes only by a click in the chooser. The tier
 * price follows the form live: when quantity, variant or order change, the app re-resolves with
 * the frozen source kept and the result goes into the form (price and tax documents, the legacy
 * unit/total numbers). The workflow does the same after the save.
 */
export default function PriceInput(props: Props) {
    const { value, onChange, path, widget } = props;
    const appName = widget?.configuration?.appName || DEFAULT_APP;
    const api = useAppApi(appName);
    const actions = useFormActions();
    const initialValues = useFormInitialValues();
    const positionHid = typeof initialValues?._hid === "string" && initialValues._hid ? initialValues._hid : undefined;
    const variant = useFormField("variant");
    const product = useFormField("product");
    const order = useFormField("order");
    const inquiry = useFormField("inquiry");
    const qty = useFormField("qty");
    const calculatedPrice = useFormField("calculatedPrice");
    const allFields = useFormAllFields();
    const provider = useProvider(widget?.configuration);
    const [providerMessages, setProviderMessages] = useState<Array<ProviderMessage>>([]);

    const [resolved, setResolved] = useState<Resolved | null>(null);
    const [available, setAvailable] = useState<Array<ProviderBasis>>([]);
    // The candidates of the last resolution, live or inspected: the summary shows the frozen
    // source's tiers from them without another call when it can.
    const candidatesRef = useRef<Array<PriceCandidate> | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [selection, setSelection] = useState<string>(AUTOMATIC);
    const [optional, setOptional] = useState<Array<string>>([]);
    const [manualPrice, setManualPrice] = useState<string>("");
    const [note, setNote] = useState<string>(value?.note ?? "");
    const [warnings, setWarnings] = useState<Array<string>>([]);

    // The form's computed tiers travel along when the form has the field (undefined = not rendered).
    const calculated = calculatedPrice ? (calculatedPrice.value as CalculatedPrice | null | undefined) ?? null : undefined;
    const inline = useMemo(() => ({
        order: hidOf(order?.value), inquiry: hidOf(inquiry?.value), variant: hidOf(variant?.value), product: hidOf(product?.value), qty: amountOf(qty?.value), calculatedPrice: calculated,
    }), [order?.value, inquiry?.value, variant?.value, product?.value, qty?.value, calculated]);

    // For a saved position the app reads the record, but the form may hold newer values than the
    // record (the user is editing), so the inline shape is sent as well and wins on the server.
    const request = useMemo<ResolveRequest>(() => ({ positionHid, position: inline }), [positionHid, inline]);

    const call = async (body: ResolveRequest): Promise<Resolved | null> => {
        setBusy(true);
        setError(null);
        try {
            const response = await api.post<Resolved>("/price/resolve", body);
            candidatesRef.current = response.data?.candidates ?? candidatesRef.current;
            return response.data;
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            return null;
        } finally {
            setBusy(false);
        }
    };

    const write = (result: Resolved) => {
        if (!result.price) return;
        onChange(result.price, path);
        const parent = path.slice(0, -1);
        actions.setValue({ fieldPath: [...parent, "tax"], value: result.tax });
        actions.setValue({ fieldPath: [...parent, "unitPrice"], value: result.unitPrice });
        actions.setValue({ fieldPath: [...parent, "totalPrice"], value: result.totalPrice });
        setWarnings(result.warnings ?? []);
    };

    // Live: the tier price follows quantity, variant, order and a computed price — with the frozen source kept.
    const calculatedKey = calculated ? `${calculated.providerRef ?? ""}:${calculated.inputHash ?? ""}:${calculated.tiers?.length ?? 0}` : "";
    const liveKey = `${inline.variant ?? ""}|${inline.product ?? ""}|${inline.order ?? ""}|${inline.inquiry ?? ""}|${inline.qty ?? ""}|${calculatedKey}`;
    const lastLiveKey = useRef<string | null>(value?.unitPrice ? liveKey : null);
    const valueRef = useRef(value);
    valueRef.current = value;
    useEffect(() => {
        if (!(inline.variant || inline.product) || !inline.qty || lastLiveKey.current === liveKey) {
            return;
        }
        const timer = setTimeout(async () => {
            lastLiveKey.current = liveKey;
            const result = await call({ ...request, choice: choiceOf(valueRef.current) });
            if (result?.price && result.price.contextHash !== valueRef.current?.contextHash) {
                write(result);
            }
        }, LIVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [liveKey]); // eslint-disable-line react-hooks/exhaustive-deps

    // The position as the provider's target: the form's values, unsaved changes included, so a
    // calculation just picked (or a frozen price pinning one) counts before the save.
    const target = (): ProviderTarget => ({
        hid: positionHid,
        product: inline.product,
        variant: inline.variant,
        // Composed from the leaf states: the document states above them are not updated when
        // the user types, so reading them would send the values as loaded.
        variationValues: documentOfFields(allFields, "variationValues"),
        specificationValues: documentOfFields(allFields, "specificationValues"),
        record: recordOfFields(allFields),
    });

    // A price provider (the calculator, say) computes tiers for this very position; the form gets
    // them as `calculatedPrice`, and the live resolution above picks them up as a source. With
    // `calculation` the provider computes with that source instead of the one it would pick.
    const compute = async (calculation?: string): Promise<CalculatedPrice | null | undefined> => {
        const response = await provider.call({
            target: target(),
            quantities: inline.qty ? [inline.qty] : undefined,
            existing: calculated ? { providerRef: calculated.providerRef, inputHash: calculated.inputHash } : undefined,
            calculation,
        });
        if (!response) return undefined;
        if (!response.unchanged) setProviderMessages(response.messages);
        if (response.unchanged && calculated?.tiers?.length) return calculated;
        const document = response.tiers.length > 0 ? calculatedFromResponse(response) : null;
        const parent = path.slice(0, -1);
        actions.setValue({ fieldPath: [...parent, "calculatedPrice"], value: document });
        return document;
    };
    // "Calculate" is the click that prefers the computation: once computed, the source is set to
    // it exactly as a pick in the chooser would — the ranking of the sources stays as it is, the
    // frozen choice puts this computation in front of the tables.
    const calculate = async () => {
        const document = await compute();
        if (!document?.tiers?.length) return;
        const frozen = valueRef.current;
        const result = await call({
            ...request,
            position: { ...request.position, calculatedPrice: document },
            choice: {
                source: "calculated",
                sourceRef: document.basis?.ref ?? document.providerRef ?? document.provider,
                optionalRules: frozen?.rulesApplied?.map((applied) => applied.rule) ?? [],
                note: frozen?.note,
            },
            force: true,
        });
        if (!result?.price) {
            setError(result?.reason ?? "no price");
            return;
        }
        write(result);
        setResolved(null);
    };

    // The chooser opens on what the position has: a frozen manual choice stays selected (with its
    // price and optional rules), otherwise the automatic source. A provider adds the sources it
    // could compute the position with, so one of them can be picked before it exists.
    const inspect = async () => {
        const [result, probe] = await Promise.all([
            call({ ...request, force: true }),
            provider.provider ? provider.call({ target: target(), probe: true }) : Promise.resolve(null),
        ]);
        setAvailable(probe?.available ?? []);
        if (result) {
            setResolved(result);
            const frozen = value?.manual && value.source ? value : undefined;
            if (frozen?.source === MANUAL) {
                setSelection(MANUAL);
                setManualPrice(frozen.unitPrice?.amount !== undefined ? String(frozen.unitPrice.amount) : "");
            } else if (frozen?.source) {
                setSelection(candidateKey(frozen.source, frozen.sourceRef));
            } else {
                setSelection(AUTOMATIC);
            }
            setOptional(frozen?.rulesApplied?.map((applied) => applied.rule) ?? []);
        }
    };

    const choice = (): PriceChoice | undefined => {
        if (selection === AUTOMATIC && optional.length === 0 && !note) {
            return undefined;
        }
        if (selection === MANUAL) {
            return { source: MANUAL, manualUnitPrice: Number(manualPrice.replace(",", ".")), optionalRules: optional, note };
        }
        if (selection.startsWith(COMPUTE)) {
            return { source: "calculated", sourceRef: selection.slice(COMPUTE.length), optionalRules: optional, note: note || undefined };
        }
        const picked = resolved?.candidates.find((candidate) => candidateKey(candidate.source, candidate.sourceRef) === selection);
        return { source: picked?.source, sourceRef: picked?.sourceRef, optionalRules: optional, note: note || undefined };
    };

    const apply = async () => {
        // A source picked before it exists is computed first; the resolution then sees its tiers.
        let position = request.position;
        if (selection.startsWith(COMPUTE)) {
            const document = await compute(selection.slice(COMPUTE.length));
            if (!document?.tiers?.length) {
                // A failed call shows the provider's error; an answer without tiers its messages.
                if (document === null) setError("the calculation answered no price");
                return;
            }
            position = { ...position, calculatedPrice: document };
        }
        const result = await call({ ...request, position, choice: choice(), force: true });
        if (!result?.price) {
            setError(result?.reason ?? "no price");
            return;
        }
        lastLiveKey.current = liveKey;
        write(result);
        setResolved(null);
    };

    const manualInvalid = selection === MANUAL && (Number.isNaN(Number(manualPrice.replace(",", "."))) || manualPrice.trim() === "");

    // The tiers of the frozen source: from the last resolution when it is at hand, else resolved once.
    const sourceTiers = async (): Promise<Array<PriceTier> | undefined> => {
        const frozen = valueRef.current;
        if (!frozen?.source) return undefined;
        const matches = (candidate: PriceCandidate) => candidate.source === frozen.source && (!frozen.sourceRef || candidate.sourceRef === frozen.sourceRef);
        const known = candidatesRef.current?.find(matches);
        if (known) return known.tiers;
        const result = await call({ ...request, force: true });
        return result?.candidates.find(matches)?.tiers;
    };

    return (
        <>
                <Stack spacing={1.5} sx={{ mt: 1 }}>
                    <PriceSummary price={value} sourceTiers={sourceTiers} />
                    {warnings.map((warning) => <Alert key={warning} severity="warning" variant="outlined" sx={{ py: 0 }}>{warning}</Alert>)}
                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        <Button size="small" variant="outlined" onClick={inspect} disabled={busy} startIcon={busy ? <CircularProgress size={14} /> : undefined}>
                            <T>Choose price source</T>
                        </Button>
                        {provider.provider && (
                            <Button size="small" variant="outlined" onClick={calculate} disabled={provider.busy || !(inline.variant || inline.product)} startIcon={provider.busy ? <CircularProgress size={14} /> : undefined}>
                                <T>Calculate</T>
                            </Button>
                        )}
                    </Stack>
                    {provider.error && <Alert severity="error" variant="outlined">{provider.error}</Alert>}
                    {providerMessages.map((message, index) => <Alert key={`p${index}`} severity={message.severity} variant="outlined" sx={{ py: 0 }}>{message.text}</Alert>)}
                    {error && <Alert severity="error" variant="outlined">{error}</Alert>}
                    {resolved && (
                        <Stack spacing={1.5} sx={{ p: 1.5, border: 1, borderColor: "divider", borderRadius: 1 }}>
                            {resolved.warnings?.map((warning) => <Alert key={warning} severity="warning" variant="outlined" sx={{ py: 0 }}>{warning}</Alert>)}
                            {resolved.reason && <Alert severity="info" variant="outlined" sx={{ py: 0 }}>{resolved.reason}</Alert>}
                            <Typography variant="subtitle2"><T>Source</T></Typography>
                            <RadioGroup value={selection} onChange={(event) => setSelection(event.target.value)}>
                                <FormControlLabel value={AUTOMATIC} control={<Radio size="small" />} label={<>
                                    <T>Automatic</T>{resolved.price ? <>: {formatMoney(resolved.price.unitPrice)} ({candidateLabel(resolved.price)})</> : ""}
                                </>} />
                                {resolved.candidates.map((candidate) => (
                                    <FormControlLabel key={candidateKey(candidate.source, candidate.sourceRef)} value={candidateKey(candidate.source, candidate.sourceRef)}
                                        control={<Radio size="small" />}
                                        label={<>
                                            {candidateLabel(candidate)}: {formatMoney(candidate.listUnitPrice)}
                                            {candidate.tierQty !== undefined ? ` (≥ ${candidate.tierQty})` : ""}
                                            {candidate.reason ? ` · ${candidate.reason}` : ""}
                                        </>} />
                                ))}
                                {computable(available, resolved.candidates).map((basis) => (
                                    <FormControlLabel key={`${COMPUTE}${basis.ref}`} value={`${COMPUTE}${basis.ref}`}
                                        control={<Radio size="small" />}
                                        label={<>
                                            <T>{BASIS_LABELS[basis.level]}</T>{basis.label ? ` ${basis.label}` : ""} · <T>computed when applied</T>
                                        </>} />
                                ))}
                                <FormControlLabel value={MANUAL} control={<Radio size="small" />} label={<T>Manual</T>} />
                            </RadioGroup>
                            {selection === MANUAL && (
                                <TextField size="small" label={<T>Unit price</T>} value={manualPrice} onChange={(event) => setManualPrice(event.target.value)} error={manualInvalid} sx={{ maxWidth: 220 }} />
                            )}
                            {resolved.offers.length > 0 && (
                                <>
                                    <Divider />
                                    <Typography variant="subtitle2"><T>Optional rules</T></Typography>
                                    {resolved.offers.map((offer) => (
                                        <FormControlLabel key={offer._hid}
                                            control={<Checkbox size="small" checked={optional.includes(offer._hid)}
                                                onChange={(event) => setOptional(event.target.checked ? [...optional, offer._hid] : optional.filter((hid) => hid !== offer._hid))} />}
                                            label={`${offer.label} (${offer.operation === "percent" ? `${offer.value > 0 ? "+" : ""}${offer.value} %` : offer.operation === "fixedPrice" ? `= ${formatMoney(offer.value)}` : formatSignedMoney(offer.value)})`} />
                                    ))}
                                </>
                            )}
                            <TextField size="small" label={<T>Note</T>} value={note} onChange={(event) => setNote(event.target.value)}
                                helperText={selection === MANUAL && !note ? <T>Required when the price was set manually.</T> : undefined} />
                            <Stack direction="row" spacing={1}>
                                <Button size="small" variant="contained" onClick={apply} disabled={busy || manualInvalid || (selection === MANUAL && !note)}>
                                    <T>Apply</T>
                                </Button>
                                <Button size="small" onClick={() => setResolved(null)} disabled={busy}><T>Cancel</T></Button>
                            </Stack>
                        </Stack>
                    )}
                </Stack>
        </>
    );
}
