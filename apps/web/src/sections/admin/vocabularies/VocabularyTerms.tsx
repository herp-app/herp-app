import type { ISchema, IValues } from "herp-types";
import type { IVocabularySummary } from "./VocabulariesSection";
import { useCallback, useMemo, useState } from "react";
import { Alert, Paper, Stack, Typography } from "@mui/material";
import Axios from "axios";
import Form from "../../../components/forms/Form";
import Config from "../../../Config";
import T, { useT } from "../../../components/translation/Translation";
import { useSystemLogMessage } from "../../../components/systemLogMessages/SystemLogMessagesContext";
import { clientMessage } from "../../../components/systemLogMessages/utils";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const TERMS_FORM_HID = "Form.6a87db54d2fd536127cdb13a";

interface ITerm {
    label?: string;
    active?: boolean;
}

/**
 * A field hid has to be stable across renders — the form binds its atoms to it
 * — but a term's key is the only stable thing we have. Deriving the hid from
 * the key keeps the binding put while the label is being typed.
 */
function fieldHid(prefix: string, key: string): string {
    let hash = 0;
    for (let index = 0; index < key.length; index++) {
        hash = (hash * 31 + key.charCodeAt(index)) >>> 0;
    }
    const tail = `${prefix}${hash.toString(16)}`.padEnd(24, "0").slice(0, 24);
    return tail;
}

/** One `label` + `active` pair per term, keyed by the term's stable key. */
function buildTermsSchema(terms: Record<string, ITerm>): ISchema {
    const schema: ISchema = {};
    for (const key of Object.keys(terms)) {
        schema[key] = {
            _hid: `Field__document.${fieldHid("d", key)}`,
            type: "field",
            fieldType: "document",
            bundle: BUNDLE,
            name: key,
            label: key,
            fields: {
                label: {
                    _hid: `Field__string.${fieldHid("s", key)}`,
                    type: "field",
                    fieldType: "string",
                    bundle: BUNDLE,
                    name: `${key}Label`,
                    label: "Label",
                },
                active: {
                    _hid: `Field__boolean.${fieldHid("b", key)}`,
                    type: "field",
                    fieldType: "boolean",
                    bundle: BUNDLE,
                    name: `${key}Active`,
                    label: "Offered for new input",
                },
            },
        } as unknown as ISchema[string];
    }
    return schema;
}

/**
 * Curating surface for one vocabulary's terms: relabel, and retire from new
 * input.
 *
 * There is no delete. A record stores the term's KEY, so removing a term would
 * leave existing records pointing at nothing — and no read path could tell that
 * apart from a typo. Deactivating stops it being offered while every value
 * already entered stays readable, which is the behaviour the field enforces.
 */
export default function VocabularyTerms({ vocabulary, onChanged }: { vocabulary: IVocabularySummary; onChanged: () => void }) {
    const t = useT();
    const { addMessage } = useSystemLogMessage();
    const [error, setError] = useState<string>();

    const terms = useMemo(() => vocabulary.terms ?? {}, [vocabulary]);
    const schema = useMemo(() => buildTermsSchema(terms), [terms]);
    const values = useMemo(() => {
        const built: Record<string, unknown> = { _hid: "" };
        for (const [key, term] of Object.entries(terms)) {
            built[key] = { label: term?.label ?? key, active: term?.active !== false };
        }
        return built as unknown as IValues;
    }, [terms]);

    const submit = useCallback(async (submitted: IValues) => {
        setError(undefined);
        const next = submitted as unknown as Record<string, ITerm | undefined>;

        // Only what actually changed is sent: each term is its own write, so an
        // untouched one must not be rewritten just because the form was saved.
        const changed = Object.entries(terms).filter(([key, term]) => {
            const edited = next[key];
            if (!edited) return false;
            return (edited.label ?? "") !== (term?.label ?? key)
                || (edited.active !== false) !== (term?.active !== false);
        });

        if (changed.length === 0) return;

        try {
            for (const [key] of changed) {
                const edited = next[key] as ITerm;
                await Axios.patch(`${Config.backend_uri}/vocabularies/${vocabulary.name}/terms/${key}`, {
                    label: edited.label,
                    active: edited.active !== false,
                });
            }
            addMessage(clientMessage({
                title: t("Vocabulary"),
                message: t("Updated the terms"),
                variant: "success",
            }));
            onChanged();
        } catch (caught) {
            const data = (caught as { response?: { data?: { errorText?: string; message?: string } } })?.response?.data;
            setError(data?.errorText ?? data?.message ?? t("Could not update the terms"));
            throw caught;
        }
    }, [terms, vocabulary.name, addMessage, t, onChanged]);

    return <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={2}>
            <Stack spacing={0.5}>
                <Typography variant="subtitle1">{vocabulary.label || vocabulary.name}</Typography>
                <Typography variant="body2" color="text.secondary">
                    <T>A term keeps its key forever — relabelling is safe, and retiring one keeps existing records readable.</T>
                </Typography>
            </Stack>

            {error && <Alert severity="error">{error}</Alert>}

            {Object.keys(terms).length === 0
                ? <Typography variant="body2" color="text.secondary">
                    <T>No term yet. Terms appear here as users add them while entering data.</T>
                </Typography>
                : <Form
                    key={vocabulary.hid}
                    hid={TERMS_FORM_HID}
                    name="vocabularyTerms"
                    schema={schema}
                    publishContext={false}
                    values={values}
                    onSubmit={submit}
                />}
        </Stack>
    </Paper>;
}
