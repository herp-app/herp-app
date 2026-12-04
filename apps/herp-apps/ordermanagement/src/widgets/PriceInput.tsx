import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Checkbox, Divider, Select, Stack, Text, TextField, type SelectOption } from "herp-ui";
import { T, useAppApi, useFormActions, useFormField, useFormInitialValues, useT, type InputWidgetProps } from "herp-widget";
import type { CalculatedPrice, PriceCandidate, PriceChoice, PriceDocument, PriceRule, PriceSource, PriceTier, ResolveRequest, ResolveResult } from "../pricing/types.js";
import PriceSummary from "./PriceSummary.js";
import { amountOf, formatMoney, formatSignedMoney, hidOf, sourceLabel } from "./priceFormat.js";
import styles from "./price.module.css";

/**
 * @file The `priceInput` widget: the price of a position in its form. It shows the frozen price,
 * follows quantity and article live and lets the user choose the price source, optional rules or
 * a manual price. A calculated price of the position is one of the sources, as data: this widget
 * never computes one.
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

function candidateKey(source: PriceSource, sourceRef?: string): string {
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
 * The source (which table, a calculated price or a manual price) changes only by a click in the
 * chooser. The tier price follows the form live: when quantity, variant or document change, the
 * app resolves again with the frozen source kept and the result goes into the form (price and tax
 * documents, the plain unit and total numbers). The workflow does the same after the save.
 */
export default function PriceInput(props: Props) {
    const { value, onChange, path, widget } = props;
    const appName = widget?.configuration?.appName || DEFAULT_APP;
    const api = useAppApi(appName);
    const actions = useFormActions();
    const t = useT();
    const initialValues = useFormInitialValues();
    const positionHid = typeof initialValues?._hid === "string" && initialValues._hid ? initialValues._hid : undefined;
    const variant = useFormField("variant");
    const product = useFormField("product");
    const order = useFormField("order");
    const inquiry = useFormField("inquiry");
    const qty = useFormField("qty");
    const calculatedPrice = useFormField("calculatedPrice");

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

    // The calculated tiers travel along when the form has the field (undefined = not rendered, the
    // app then reads the record's).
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

    // Live: the tier price follows quantity, variant, document and a calculated price, with the frozen source kept.
    const calculatedKey = calculated ? `${calculated.providerRef ?? ""}:${calculated.inputHash ?? ""}:${calculated.calculatedAt ?? ""}:${calculated.tiers?.length ?? 0}` : "";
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

    /** A source's name in the chooser: the source, with the calculation it was computed from. */
    const nameOf = (source: Pick<PriceCandidate, "source" | "basis">): string =>
        `${t(sourceLabel(source.source, source.basis))}${source.basis?.label ? ` ${source.basis.label}` : ""}`;
    const sourceOptions: Array<SelectOption> = resolved ? [
        {
            value: AUTOMATIC,
            label: `${t("Automatic")}${resolved.price ? `: ${formatMoney(resolved.price.unitPrice)} (${nameOf(resolved.price)})` : ""}`,
        },
        ...resolved.candidates.map((candidate) => ({
            value: candidateKey(candidate.source, candidate.sourceRef),
            label: `${nameOf(candidate)}: ${formatMoney(candidate.listUnitPrice)}`
                + `${candidate.tierQty !== undefined ? ` (≥ ${candidate.tierQty})` : ""}`
                + `${candidate.reason ? ` · ${candidate.reason}` : ""}`,
        })),
        { value: MANUAL, label: t("Manual") },
    ] : [];

    return (
        <Stack spacing={1.5} className={styles.root}>
            <PriceSummary price={value} sourceTiers={sourceTiers} />
            {warnings.map((warning) => <Alert key={warning} severity="warning" variant="outlined">{warning}</Alert>)}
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
                    {selection === MANUAL && (
                        <TextField size="small" className={styles.unitPrice} label={<T>Unit price</T>} value={manualPrice} onValueChange={setManualPrice} error={manualInvalid} />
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
