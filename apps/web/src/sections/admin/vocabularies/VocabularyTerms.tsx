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
import { localFieldHid } from "../../../utils/localFieldHid";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const TERMS_FORM_HID = "Form.6a87db54d2fd536127cdb13a";

interface ITerm {
    label?: string;
    active?: boolean;
}

/** One `label` + `active` pair per term, keyed by the term's stable key. */
function buildTermsSchema(terms: Record<string, ITerm>): ISchema {
    const schema: ISchema = {};
    for (const key of Object.keys(terms)) {
        // Seeded hids: the form binds its atoms to the field hid, so it has to
        // come out identical on every render for the same term.
        schema[key] = {
            _hid: localFieldHid("document", `vocabularyTerm:${key}`),
            type: "field",
            fieldType: "document",
            bundle: BUNDLE,
            name: key,
            label: key,
            fields: {
                label: {
                    _hid: localFieldHid("string", `vocabularyTerm:${key}:label`),
                    type: "field",
                    fieldType: "string",
                    bundle: BUNDLE,
                    name: `${key}Label`,
                    label: "Label",
                },
                active: {
                    _hid: localFieldHid("boolean", `vocabularyTerm:${key}:active`),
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
