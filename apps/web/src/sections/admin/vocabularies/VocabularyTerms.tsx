import type { ISchema, IValues, IVocabularyTerm } from "herp-types";
import { Alert } from "herp-ui";
import type { IVocabularySummary } from "./VocabulariesSection";
import { useCallback, useMemo, useState } from "react";
import { Paper, Stack, Typography } from "@mui/material";
import Axios from "axios";
import Form from "../../../components/forms/Form";
import Config from "../../../Config";
import T, { useT } from "../../../components/translation/Translation";
import { useSystemLogMessage } from "../../../components/systemLogMessages/SystemLogMessagesContext";
import { clientMessage } from "../../../components/systemLogMessages/utils";
import { localFieldHid } from "../../../utils/localFieldHid";

/**
 * @file The curating surface of one vocabulary in Administration > Vocabularies: relabel, colour
 * and retire its terms.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const TERMS_FORM_HID = "Form.6a87db54d2fd536127cdb13a";
/** FieldStringColor — the colour picker widget (hex / MUI preset), as layout badges use it. */
const COLOR_WIDGET = "FieldWidgetType.67ce1a01b3f4e7a1c0d5e003";

/** A term as the form edits it: the colour widget empties a colour with null. */
export type ITermEdit = Omit<IVocabularyTerm, "color"> & { color?: string | null };

/** One `label` + `color` + `active` set per term, keyed by the term's stable key. */
function buildTermsSchema(terms: Record<string, IVocabularyTerm>): ISchema {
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
                color: {
                    _hid: localFieldHid("string", `vocabularyTerm:${key}:color`),
                    type: "field",
                    fieldType: "string",
                    bundle: BUNDLE,
                    name: `${key}Color`,
                    label: "Color",
                    description: "Color of the term's chip in tag displays. Empty shows the default chip.",
                    optional: true,
                    options: { format: "color" },
                    defaultInputWidget: { widgetType: COLOR_WIDGET },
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

/** One term write: the PATCH body of a term that the form changed. */
export interface ITermPatch {
    key: string;
    body: { label?: string; active: boolean; color?: string | null };
}

/**
 * The writes a saved terms form needs. Only what actually changed is sent:
 * each term is its own write, so an untouched one must not be rewritten just
 * because the form was saved. The colour is only sent when it changed, and an
 * emptied colour is sent as null, which removes it.
 */
export function termPatches(terms: Record<string, IVocabularyTerm>, next: Record<string, ITermEdit | undefined>): Array<ITermPatch> {
    const patches: Array<ITermPatch> = [];
    for (const [key, term] of Object.entries(terms)) {
        const edited = next[key];
        if (!edited) continue;
        const labelChanged = (edited.label ?? "") !== (term?.label ?? key);
        const colorChanged = (edited.color ?? "") !== (term?.color ?? "");
        const activeChanged = (edited.active !== false) !== (term?.active !== false);
        if (!labelChanged && !colorChanged && !activeChanged) continue;
        patches.push({
            key,
            body: {
                label: edited.label,
                active: edited.active !== false,
                ...(colorChanged ? { color: edited.color || null } : {}),
            },
        });
    }
    return patches;
}

/**
 * Curating surface for one vocabulary's terms: relabel, colour, and retire
 * from new input. The colour is what tag displays fill the term's chip with.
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
            built[key] = { label: term?.label ?? key, color: term?.color ?? null, active: term?.active !== false };
        }
        return built as unknown as IValues;
    }, [terms]);

    const submit = useCallback(async (submitted: IValues) => {
        setError(undefined);
        const patches = termPatches(terms, submitted as unknown as Record<string, ITermEdit | undefined>);
        if (patches.length === 0) return;

        try {
            for (const patch of patches) {
                await Axios.patch(`${Config.backend_uri}/vocabularies/${vocabulary.name}/terms/${patch.key}`, patch.body);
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
