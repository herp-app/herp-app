import type { ISchema, IValues, IVocabularyTerm } from "herp-types";
import { Alert, Dialog, DialogContent, DialogTitle } from "herp-ui";
import { useCallback, useMemo, useState } from "react";
import {
    Box,
    Button,
    Chip,
    List,
    ListItemButton,
    ListItemText,
    Paper,
    Stack,
    Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import Axios from "axios";
import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import Form from "../../../components/forms/Form";
import LoadingConfiguration from "../../../ui/loadingIndicators/LoadingConfiguration";
import useConfiguration from "../../../utils/useConfiguration";
import Config from "../../../Config";
import T, { useT, t as translateText } from "../../../components/translation/Translation";
import { useSystemLogMessage } from "../../../components/systemLogMessages/SystemLogMessagesContext";
import { clientMessage } from "../../../components/systemLogMessages/utils";
import VocabularyTerms from "./VocabularyTerms";

/**
 * @file Administration > Vocabularies: lists the vocabularies, creates new ones and opens the
 * curating surface of the selected one.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const CREATE_FORM_HID = "Form.6a87db516f5ca53cb03edc99";
/** `FieldStringMachineName` — derives the machine name from the label field. */
const MACHINE_NAME_WIDGET = "FieldWidgetType.67ce1a01b3f4e7a1c0d5e005";

export interface IVocabularySummary {
    hid: string;
    name: string;
    label: string;
    terms: Record<string, IVocabularyTerm>;
}

/**
 * Label and machine name of a new vocabulary.
 *
 * The label is what people type; the name is derived from it by
 * `FieldStringMachineName` — the same widget the menu and entity designers use,
 * so a machine name is minted the same way everywhere and stays correctable by
 * hand. It is the contract a field's reference falls back to, so it is asked
 * for once and never rewritten afterwards.
 */
const createSchema: ISchema = {
    label: {
        _hid: "Field__string.6a87db539adf28575bcb18e2",
        type: "field",
        fieldType: "string",
        bundle: BUNDLE,
        name: "label",
        label: "Label",
        description: "What people see when picking this list, e.g. \"Colours\".",
    } as unknown as ISchema[string],
    name: {
        _hid: "Field__string.6a87db529fb11987667b84f7",
        type: "field",
        fieldType: "string",
        bundle: BUNDLE,
        name: "name",
        label: "Name",
        defaultInputWidget: {
            widgetType: MACHINE_NAME_WIDGET,
        },
    } as unknown as ISchema[string],
};

/**
 * Manager for vocabularies — the shared value lists behind `fieldType:
 * vocabulary`.
 *
 * Curating is deliberately separate from using: everyone with
 * `vocabulary:extend` adds a term while entering data, but relabelling,
 * colouring and retiring terms happens here, under `vocabulary:manage`. Terms are never
 * deleted, only deactivated: records store the term's key, and deleting one
 * would leave them pointing at nothing.
 */
export default function VocabulariesSection() {
    const t = useT();
    const { addMessage } = useSystemLogMessage();
    const [selected, setSelected] = useState<string>();
    const [adding, setAdding] = useState(false);
    const [error, setError] = useState<string>();

    const { data, isLoading, refetch } = useConfiguration<{ data: Array<IVocabularySummary>; length: number }>(
        "/vocabularies",
        // Vocabularies are data, not configuration: terms added by users while
        // entering data must show up on the next visit, not after a reload.
        { staleTime: 0, refetchOnMount: "always" },
    );
    const vocabularies = useMemo(() => data?.data ?? [], [data]);
    /** The resolver caps the listing; anything beyond the cap is not shown. */
    const truncated = !!data && vocabularies.length < data.length;
    const current = vocabularies.find(vocabulary => vocabulary.name === selected);

    const create = useCallback(async (submitted: IValues) => {
        setError(undefined);
        const values = submitted as unknown as { name?: string; label?: string };
        try {
            const created = await Axios.post<IVocabularySummary>(`${Config.backend_uri}/vocabularies`, {
                name: values.name,
                label: values.label,
            });
            await refetch();
            setSelected(created.data.name);
            setAdding(false);
            addMessage(clientMessage({ title: t("Vocabulary"), message: t("Created the vocabulary"), variant: "success" }));
        } catch (caught) {
            const message = (caught as { response?: { data?: { errorText?: string; message?: string } } })
                ?.response?.data;
            setError(message?.errorText ?? message?.message ?? t("Could not create the vocabulary"));
            throw caught;
        }
    }, [refetch, addMessage, t]);

    if (isLoading) return <LoadingConfiguration />;

    return <Section>
        <SectionHeader
            title="Vocabularies"
            subtitle="Shared value lists that users may extend while entering data."
            actions={
                <Button startIcon={<AddIcon />} onClick={() => { setError(undefined); setAdding(true); }}>
                    {t("New vocabulary")}
                </Button>
            }
        />
        <SectionContent>
            <Box sx={{ display: "flex", gap: 2, alignItems: "flex-start" }}>
                <Paper variant="outlined" sx={{ width: 280, flexShrink: 0 }}>
                    {vocabularies.length === 0
                        ? <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                            <T>No vocabulary has been created yet.</T>
                        </Typography>
                        : <List dense disablePadding>
                            {vocabularies.map(vocabulary => (
                                <ListItemButton
                                    key={vocabulary.hid}
                                    selected={vocabulary.name === selected}
                                    onClick={() => setSelected(vocabulary.name)}
                                >
                                    <ListItemText
                                        primary={vocabulary.label || vocabulary.name}
                                        secondary={vocabulary.name}
                                    />
                                    <Chip size="small" label={Object.keys(vocabulary.terms ?? {}).length} />
                                </ListItemButton>
                            ))}
                        </List>}
                    {truncated && <Typography variant="caption" color="text.secondary" sx={{ display: "block", p: 1.5 }}>
                        {t("Showing the first $shown of $total vocabularies.", {
                            "$shown": vocabularies.length,
                            "$total": data?.length ?? 0,
                        })}
                    </Typography>}
                </Paper>

                <Box sx={{ flex: 1, minWidth: 0 }}>
                    {current
                        ? <VocabularyTerms vocabulary={current} onChanged={() => { void refetch(); }} />
                        : <Typography variant="body2" color="text.secondary">
                            <T>Select a vocabulary to see and curate its terms.</T>
                        </Typography>}
                </Box>
            </Box>

            <Dialog open={adding} onClose={() => setAdding(false)} fullWidth maxWidth="sm" closeText={translateText("Close")}>
                <DialogTitle><T>New vocabulary</T></DialogTitle>
                <DialogContent>
                    <Stack spacing={2} sx={{ pt: 1 }}>
                        {error && <Alert severity="error">{error}</Alert>}
                        <Form
                            hid={CREATE_FORM_HID}
                            name="vocabularyCreate"
                            schema={createSchema}
                            publishContext={false}
                            values={{ _hid: "", label: "", name: "" } as IValues}
                            onSubmit={create}
                        />
                    </Stack>
                </DialogContent>
            </Dialog>
        </SectionContent>
    </Section>;
}
