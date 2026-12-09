import type { ICounterCompactionResult, ICounterInfo, IListResponse, ISchema, IValues } from "herp-types";
import {
    Alert,
    Button,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Icon,
    IconButton,
    SectionCard,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Text,
    Tooltip,
} from "herp-ui";
import { Fragment, useMemo, useRef, useState } from "react";
import Axios from "axios";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Config from "../../../Config";
import Form from "../../../components/forms/Form";
import type { FormActionRef } from "../../../components/forms/FormAction";
import generateTemporaryHid from "../../../utils/generateTemporaryHid";
import { useT } from "../../../components/translation/Translation";
import styles from "./SystemCountersCard.module.css";

/**
 * @file The System dashboard's counter card (`counters` slot): the counters behind `{{index(…)}}`
 * with their last handed-out value, setting a value through a hard-coded herp `<Form>`, and the
 * compaction of weight counters (kanban weights renumbered densely from 1). Scoped counters
 * (`<name>:<value>…`, one per product for example) are folded under their base name.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const COUNTERS_KEY = "/system/counters";

/** The scope part of a scoped counter's name: `10:00` of `productSku:10:00`. */
const scopeOf = (counter: ICounterInfo, base: ICounterInfo): string => counter.name.slice(base.name.length + 1);

const messageOf = (e: unknown, fallback: string): string => {
    if (Axios.isAxiosError(e)) {
        return (e.response?.data as { message?: string })?.message ?? e.message;
    }
    return e instanceof Error ? e.message : fallback;
};

const SystemCountersCard = () => {
    const t = useT();
    const queryClient = useQueryClient();
    const actionRef = useRef<FormActionRef>(null);
    const [resetSignal, setResetSignal] = useState(0);
    const [compacting, setCompacting] = useState<ICounterInfo>();
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<{ severity: "success" | "error"; text: string }>();
    const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());

    const toggleScopes = (name: string) => setUnfolded((current) => {
        const next = new Set(current);
        if (next.has(name)) next.delete(name); else next.add(name);
        return next;
    });

    const { data } = useQuery<IListResponse<ICounterInfo>>([COUNTERS_KEY], { refetchOnWindowFocus: false, retry: false });
    const counters = useMemo(() => data?.data ?? [], [data]);

    const schema = useMemo<ISchema>(() => ({
        counter: {
            _hid: generateTemporaryHid("Field__enumeration"),
            type: "field", fieldType: "enumeration", bundle: BUNDLE,
            name: "counter", label: "Counter",
            items: Object.fromEntries(counters.map((counter) => [counter.name, counter.label ?? counter.name])),
        } as unknown as ISchema[string],
        value: {
            _hid: generateTemporaryHid("Field__number"),
            type: "field", fieldType: "number", bundle: BUNDLE,
            name: "value", label: "Last handed-out value",
            options: { min: 0 },
        } as unknown as ISchema[string],
    }), [counters]);

    const initialValues = useMemo<IValues>(() => ({
        _hid: "__systemCounters__" as unknown as IValues["_hid"],
        counter: "",
    } as unknown as IValues), []);

    const refresh = () => queryClient.invalidateQueries([COUNTERS_KEY]);

    const setValue = async (values: IValues) => {
        const name = String(values.counter ?? "");
        const value = Number(values.value);
        if (!name || !Number.isInteger(value) || value < 0) return;
        setResult(undefined);
        try {
            await Axios.put<ICounterInfo>(`${Config.backend_uri}/system/counters/${encodeURIComponent(name)}`, { value });
            setResult({ severity: "success", text: `${name}: ${t("next value")} ${value + 1}` });
            setResetSignal((signal) => signal + 1);
            await refresh();
        } catch (e) {
            setResult({ severity: "error", text: messageOf(e, "Setting the counter failed") });
        }
    };

    const compact = async (counter: ICounterInfo) => {
        setBusy(true);
        setResult(undefined);
        try {
            const { data: outcome } = await Axios.post<ICounterCompactionResult>(
                `${Config.backend_uri}/system/counters/${encodeURIComponent(counter.name)}/compact`,
            );
            const records = outcome.targets.reduce((sum, target) => sum + target.records, 0);
            setResult({
                severity: "success",
                text: `${counter.name}: ${records} ${t("record(s) renumbered,")} ${outcome.before.toLocaleString()} → ${outcome.after.toLocaleString()}`,
            });
            await refresh();
        } catch (e) {
            setResult({ severity: "error", text: messageOf(e, "Compaction failed") });
        } finally {
            setBusy(false);
            setCompacting(undefined);
        }
    };

    return (
        <SectionCard title={t("Counters")}>
            {counters.length > 0 && (
                <Table size="small" className={styles.table}>
                    <TableHead>
                        <TableRow>
                            <TableCell>{t("Counter")}</TableCell>
                            <TableCell align="right">{t("Value")}</TableCell>
                            <TableCell />
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {counters.map((counter) => {
                            const scopes = counter.scopes ?? [];
                            const open = unfolded.has(counter.name);
                            return (
                                <Fragment key={counter.name}>
                                    <TableRow>
                                        <TableCell>
                                            <div className={styles.nameCell}>
                                                {scopes.length > 0 && (
                                                    <IconButton
                                                        size="small"
                                                        aria-label={open ? t("Collapse") : t("Expand")}
                                                        onClick={() => toggleScopes(counter.name)}
                                                    >
                                                        <Icon name={open ? "expand_more" : "chevron_right"} size="md" />
                                                    </IconButton>
                                                )}
                                                <div>
                                                    <Text variant="body2">{counter.label ?? counter.name}</Text>
                                                    {counter.label && <Text variant="caption" color="muted">{counter.name}</Text>}
                                                    {scopes.length > 0 && (
                                                        <Text variant="caption" color="muted">{t("$count scope(s)", { "$count": scopes.length })}</Text>
                                                    )}
                                                </div>
                                            </div>
                                        </TableCell>
                                        <TableCell align="right">
                                            <Text variant="body2">{counter.value.toLocaleString()}</Text>
                                            {counter.period && (
                                                <Text variant="caption" color="muted">{counter.periodKey ?? t(counter.period)}</Text>
                                            )}
                                        </TableCell>
                                        <TableCell align="right" padding="checkbox" className={styles.actionsCell}>
                                            {counter.kind === "weight" && (
                                                <Tooltip title={t("Renumber from 1")}>
                                                    <span>
                                                        <IconButton size="small" aria-label={t("Renumber from 1")} disabled={busy} onClick={() => setCompacting(counter)}>
                                                            <Icon name="compress" size="md" />
                                                        </IconButton>
                                                    </span>
                                                </Tooltip>
                                            )}
                                            {counter.period && <Chip size="small" variant="outlined" label={t(counter.period)} />}
                                        </TableCell>
                                    </TableRow>
                                    {open && scopes.map((scoped) => (
                                        <TableRow key={scoped.name}>
                                            <TableCell className={styles.scopeCell}>
                                                <Text variant="body2">{scopeOf(scoped, counter)}</Text>
                                            </TableCell>
                                            <TableCell align="right">
                                                <Text variant="body2">{scoped.value.toLocaleString()}</Text>
                                                {scoped.period && (
                                                    <Text variant="caption" color="muted">{scoped.periodKey ?? t(scoped.period)}</Text>
                                                )}
                                            </TableCell>
                                            <TableCell />
                                        </TableRow>
                                    ))}
                                </Fragment>
                            );
                        })}
                    </TableBody>
                </Table>
            )}

            {counters.length > 0 && (
                <>
                    <Form
                        key={`${resetSignal}:${counters.length}`}
                        hid={"systemCounters"}
                        name="systemCounters"
                        schema={schema}
                        values={initialValues}
                        actionRef={actionRef}
                        showSaveButton={false}
                        publishContext={false}
                        resetSignal={resetSignal}
                        onSubmit={setValue}
                    />
                    <Stack direction="row" spacing={1.5} className={styles.actions} data-spaced={result ? "" : undefined}>
                        <Button size="small" variant="outlined" onClick={() => actionRef.current?.saved()}>
                            {t("Set value")}
                        </Button>
                    </Stack>
                </>
            )}

            {result && (
                <Alert severity={result.severity} onClose={() => setResult(undefined)}>
                    {result.text}
                </Alert>
            )}

            <Dialog role="alertdialog" open={compacting !== undefined} onClose={() => !busy && setCompacting(undefined)} maxWidth="xs">
                <DialogTitle>{t("Renumber from 1")}</DialogTitle>
                <DialogContent>
                    <Text variant="body2">
                        {compacting?.label ?? compacting?.name}: {compacting?.value.toLocaleString()} → 1…n
                    </Text>
                </DialogContent>
                <DialogActions>
                    <Button disabled={busy} onClick={() => setCompacting(undefined)}>{t("Cancel")}</Button>
                    <Button disabled={busy} variant="contained" onClick={() => compacting && compact(compacting)}>
                        {t("Renumber")}
                    </Button>
                </DialogActions>
            </Dialog>
        </SectionCard>
    );
};

export default SystemCountersCard;
