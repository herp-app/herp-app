import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Checkbox, Divider, Icon, Select, Stack, Text, TextField, type SelectOption } from "herp-ui";
import { T, useAppApi, useFormField, useFormInitialValues, useOpenRecord, useT, type InputWidgetProps } from "herp-widget";
import { providedPricesOf } from "../pricing/providedPrices.js";
import { computingProviders, failedProviders, liveStep, withoutFailed } from "../pricing/providerChannel.js";
import type { LegacyPriceSource, PriceBasis, PriceCandidate, PriceChoice, PriceDocument, PriceRule, PriceSource, ProvidedPrice, ResolveRequest, ResolveResult } from "../pricing/types.js";
import { currencySign } from "../pricing/types.js";
import PriceSummary from "./PriceSummary.js";
import { usePriceProviderChannel } from "./usePriceProviderChannel.js";
import { TierView, useUnitSymbol } from "./TierView.js";
import { LEVEL_LABELS, amountOf, formatMoney, formatSignedMoney, hidOf, sourceLabel } from "./priceFormat.js";
import styles from "./price.module.css";

/**
 * @file The `priceInput` widget: the price of a position in its form. It shows the frozen price,
 * follows quantity and article live and lets the user choose the price source, optional rules or
 * a manual price. Every provided price of the position and its article is one of the sources, with
 * its label, its tiers and its record: this widget never knows the app that provides it. While a
 * provider's widget says on the price provider channel that it computes, the price shows that it is
 * busy and waits, and resolves once when the provider is done (see pricing/providerChannel.ts). When
 * a provider's run failed, its entry in the form is stale: the price leaves it out and warns. The
 * tiers of the chosen source read like the price table, in one line with the unit of the article.
 */

export interface PriceWidgetConfiguration {
    /** Name of the app answering /price/resolve (defaults to ordermanagement.herp.app). */
    appName?: string;
}

type Props = InputWidgetProps<PriceDocument | null, PriceWidgetConfiguration>;
type Resolved = ResolveResult & { warnings?: Array<string> };
type Offer = Pick<PriceRule, "_hid" | "label" | "operation" | "value">;

const DEFAULT_APP = "ordermanagement.herp.app";
const AUTOMATIC = "automatic";
const MANUAL: PriceSource = "manual";
/** How long the form may keep changing before the tier price follows. */
const LIVE_DELAY_MS = 400;

function candidateKey(source: PriceSource | LegacyPriceSource, sourceRef?: string): string {
    return `${source}:${sourceRef ?? ""}`;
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

/** What an optional rule does to the price, as the checkbox says it. */
function offerEffect(offer: Offer): string {
    if (offer.operation === "percent") return `${offer.value > 0 ? "+" : ""}${offer.value} %`;
    if (offer.operation === "fixedPrice") return `= ${formatMoney(offer.value)}`;
    return formatSignedMoney(offer.value);
}

/**
 * The price of a position, framed by the host like every other document field.
 *
 * The source (which table, a provided price or a manual price) changes only by a click in the
 * chooser. The tier price follows the form live: when quantity, variant, document or the provided
 * prices of the position change, the app resolves again with the frozen source kept and the price
 * goes into the form. Tax and the plain unit and total numbers are written by the workflow after
 * the save: it resolves again and writes them whenever they differ from the price.
 */
export default function PriceInput(props: Props) {
    const { value, onChange, path, widget } = props;
    const appName = widget?.configuration?.appName || DEFAULT_APP;
    const api = useAppApi(appName);
    const openRecord = useOpenRecord();
    const t = useT();
    const initialValues = useFormInitialValues();
    const positionHid = typeof initialValues?._hid === "string" && initialValues._hid ? initialValues._hid : undefined;
    const variant = useFormField("variant");
    const product = useFormField("product");
    const order = useFormField("order");
    const inquiry = useFormField("inquiry");
    const qty = useFormField("qty");
    const providedField = useFormField("providedPrices");
    // The unit of the article the position names, for the tiers of the chosen source.
    const unit = useUnitSymbol({ variant: variant?.value, product: product?.value }, undefined);
    // The providers whose widgets compute right now: the live price waits for them. The providers
    // whose last run failed: their entries are left out until they compute again.
    const channel = usePriceProviderChannel();
    const computing = computingProviders(channel);
    const failed = failedProviders(channel);
    const failedKey = failed.join(",");

    const [resolved, setResolved] = useState<Resolved | null>(null);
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

    // The provided prices travel along when the form has the field (undefined = not rendered, the
    // app then reads the record's).
    const formProvided = providedField ? (providedField.value as Array<ProvidedPrice> | null | undefined) ?? null : undefined;
    const provided = useMemo(() => withoutFailed(formProvided, failedKey ? failedKey.split(",") : []), [formProvided, failedKey]);
    // A failed provider by the label of its entry; one without an entry gets the plain warning.
    const failedLabels = failed.map((ref) => providedPricesOf(formProvided).find((entry) => `${entry.provider}:${entry.key}` === ref)?.label);
    const inline = useMemo(() => ({
        order: hidOf(order?.value), inquiry: hidOf(inquiry?.value), variant: hidOf(variant?.value), product: hidOf(product?.value), qty: amountOf(qty?.value), providedPrices: provided,
    }), [order?.value, inquiry?.value, variant?.value, product?.value, qty?.value, provided]);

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

    // Only the price: no form places tax or the plain numbers, the workflow writes them after the save.
    const write = (result: Resolved) => {
        if (!result.price) return;
        onChange(result.price, path);
        setWarnings(result.warnings ?? []);
    };

    // Live: the tier price follows quantity, variant, document and the provided prices, with the
    // frozen source kept, and waits while a provider computes.
    const providedKey = providedPricesOf(provided)
        .map((entry) => `${entry.provider}:${entry.key}:${entry.inputHash ?? ""}:${entry.calculatedAt ?? ""}:${JSON.stringify(entry.tiers ?? [])}`)
        .join(",");
    const liveKey = `${inline.variant ?? ""}|${inline.product ?? ""}|${inline.order ?? ""}|${inline.inquiry ?? ""}|${inline.qty ?? ""}|${providedKey}`;
    const lastLiveKey = useRef<string | null>(value?.unitPrice ? liveKey : null);
    const valueRef = useRef(value);
    valueRef.current = value;
    const step = liveStep({ hasArticle: Boolean(inline.variant || inline.product), hasQty: Boolean(inline.qty), computing, liveKey, lastLiveKey: lastLiveKey.current });
    // After waiting for a provider the form has settled already: resolve without the delay.
    const waited = useRef(false);
    if (step === "wait") waited.current = true;
    useEffect(() => {
        if (step !== "resolve") {
            return;
        }
        const timer = setTimeout(async () => {
            lastLiveKey.current = liveKey;
            waited.current = false;
            const result = await call({ ...request, choice: choiceOf(valueRef.current) });
            if (result?.price && result.price.contextHash !== valueRef.current?.contextHash) {
                write(result);
            }
        }, waited.current ? 0 : LIVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [liveKey, step]); // eslint-disable-line react-hooks/exhaustive-deps
    // Feedback from the first change on: a provider computes, the price is about to follow, or a call runs.
    const pending = computing !== "" || step !== "idle" || busy;

    // The chooser opens on what the position has: a frozen manual choice stays selected (with its
    // price and optional rules), otherwise the automatic source.
    const inspect = async () => {
        const result = await call({ ...request, force: true });
        if (!result) return;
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
    };

    const choice = (): PriceChoice | undefined => {
        if (selection === AUTOMATIC && optional.length === 0 && !note) {
            return undefined;
        }
        if (selection === MANUAL) {
            return { source: MANUAL, manualUnitPrice: Number(manualPrice.replace(",", ".")), optionalRules: optional, note };
        }
        const picked = resolved?.candidates.find((candidate) => candidateKey(candidate.source, candidate.sourceRef) === selection);
        return { source: picked?.source, sourceRef: picked?.sourceRef, optionalRules: optional, note: note || undefined };
    };

    const apply = async () => {
        const result = await call({ ...request, choice: choice(), force: true });
        if (!result?.price) {
            setError(result?.reason ?? "no price");
            return;
        }
        lastLiveKey.current = liveKey;
        write(result);
        setResolved(null);
    };

    const manualInvalid = selection === MANUAL && (Number.isNaN(Number(manualPrice.replace(",", "."))) || manualPrice.trim() === "");

    // The frozen source with its tiers: from the last resolution when it is at hand, else resolved once.
    const sourceCandidate = async (): Promise<PriceCandidate | undefined> => {
        const frozen = valueRef.current;
        if (!frozen?.source) return undefined;
        const matches = (candidate: PriceCandidate) => candidate.source === frozen.source && (!frozen.sourceRef || candidate.sourceRef === frozen.sourceRef);
        const known = candidatesRef.current?.find(matches);
        if (known) return known;
        const result = await call({ ...request, force: true });
        return result?.candidates.find(matches);
    };

    /** A source's name in the chooser: a provided price by its label and the level it applies on, a table by its source. */
    const nameOf = (source: { source: PriceSource | LegacyPriceSource; basis?: PriceBasis; label?: string }): string => {
        if (source.source === "provided") {
            const level = source.basis?.level;
            return `${source.label ?? t(sourceLabel(source.source, source.basis))}${level ? ` (${t(LEVEL_LABELS[level] ?? level)})` : ""}`;
        }
        return t(sourceLabel(source.source, source.basis));
    };
    const selected = resolved?.candidates.find((candidate) => candidateKey(candidate.source, candidate.sourceRef) === selection);
    const sourceOptions: Array<SelectOption> = resolved ? [
        {
            value: AUTOMATIC,
            label: `${t("Automatic")}${resolved.price ? `: ${formatMoney(resolved.price.unitPrice)} (${nameOf({ ...resolved.price, label: resolved.price.sourceLabel })})` : ""}`,
        },
        ...resolved.candidates.map((candidate) => ({
            value: candidateKey(candidate.source, candidate.sourceRef),
            label: `${nameOf(candidate)}: ${formatMoney(candidate.listUnitPrice)}`
                + `${candidate.tierQty !== undefined ? ` (≥ ${candidate.tierQty})` : ""}`
                // A price with a condition this position does not meet: offered, never taken by itself.
                + `${candidate.byChoice ? ` · ${t("only by choice")}` : candidate.reason ? ` · ${candidate.reason}` : ""}`,
        })),
        { value: MANUAL, label: t("Manual") },
    ] : [];

    return (
        <Stack spacing={1.5} className={styles.root}>
            <PriceSummary price={value} sourceCandidate={sourceCandidate} busy={pending} />
            {warnings.map((warning) => <Alert key={warning} severity="warning" variant="outlined">{warning}</Alert>)}
            {failedLabels.map((label, index) => (
                <Alert key={failed[index]} severity="warning" variant="outlined">
                    {label
                        ? <T replace={{ "$source$": label }}>$source$ could not compute, so its price is left out. Check the price before you save.</T>
                        : <T>A price provider could not compute, so its price is left out. Check the price before you save.</T>}
                </Alert>
            ))}
            <Stack direction="row" spacing={1} flexWrap="wrap">
                <Button size="small" variant="outlined" onClick={inspect} disabled={busy} loading={busy}>
                    <T>Choose price source</T>
                </Button>
            </Stack>
            {error && <Alert severity="error" variant="outlined">{error}</Alert>}
            {resolved && (
                <Stack spacing={1.5} className={styles.chooser}>
                    {resolved.warnings?.map((warning) => <Alert key={warning} severity="warning" variant="outlined">{warning}</Alert>)}
                    {resolved.reason && <Alert severity="info" variant="outlined">{resolved.reason}</Alert>}
                    <Select size="small" label={<T>Source</T>} value={selection} options={sourceOptions}
                        onValueChange={(next) => setSelection(next ?? AUTOMATIC)} />
                    {/* The picked source unfolded: its tiers, and for a provided price the provider's record. */}
                    {selected?.tiers?.length ? (
                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                            <TierView tiers={selected.tiers} unit={unit} layout="line" muted />
                            {selected.providerRef && (
                                <Button size="small" variant="text" startIcon={<Icon name="open_in_new" size="md" />} onClick={() => openRecord(selected.providerRef!)}>
                                    <T>Open source</T>
                                </Button>
                            )}
                        </Stack>
                    ) : null}
                    {selection === MANUAL && (
                        <TextField size="small" className={styles.unitPrice} label={<T>Unit price</T>} value={manualPrice} onValueChange={setManualPrice} error={manualInvalid}
                            endAdornment={currencySign(resolved.price?.unitPrice?.unit)} />
                    )}
                    {resolved.offers.length > 0 && (
                        <>
                            <Divider />
                            <Text variant="label"><T>Optional rules</T></Text>
                            {resolved.offers.map((offer) => (
                                <Checkbox key={offer._hid} checked={optional.includes(offer._hid)}
                                    onCheckedChange={(checked) => setOptional(checked ? [...optional, offer._hid] : optional.filter((hid) => hid !== offer._hid))}
                                    label={`${offer.label} (${offerEffect(offer)})`} />
                            ))}
                        </>
                    )}
                    <TextField size="small" label={<T>Note</T>} value={note} onValueChange={setNote}
                        helperText={selection === MANUAL && !note ? <T>Required when the price was set manually.</T> : undefined} />
                    <Stack direction="row" spacing={1}>
                        <Button size="small" variant="contained" onClick={apply} disabled={busy || manualInvalid || (selection === MANUAL && !note)}>
                            <T>Apply</T>
                        </Button>
                        <Button size="small" variant="text" onClick={() => setResolved(null)} disabled={busy}><T>Cancel</T></Button>
                    </Stack>
                </Stack>
            )}
        </Stack>
    );
}
