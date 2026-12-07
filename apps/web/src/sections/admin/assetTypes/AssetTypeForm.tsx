import type { FormActionRef } from "../../../components/forms/FormAction";
import { Button } from "herp-ui";
import type { FieldPath, ILayoutElement, ILayoutSlotMapping, ISchema, IValues, LayoutField } from "herp-types";
import { useMemo, useRef, useState } from "react";
import SaveIcon from "@mui/icons-material/Save";
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import Axios from "axios";
import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import useConfiguration from "../../../utils/useConfiguration";
import Form from "../../../components/forms/Form";
import { useDataContextById } from "../../../app/dataContext/DataContext";
import { useT } from "../../../components/translation/Translation";
import { useSystemLogMessage } from "../../../components/systemLogMessages/SystemLogMessagesContext";
import { clientMessage } from "../../../components/systemLogMessages/utils";
import LoadingConfiguration from "../../../ui/loadingIndicators/LoadingConfiguration";
import Config from "../../../Config";
import AssetTypeFieldsOverview from "./AssetTypeFieldsOverview";
import { Box } from "@mui/material";
import schemaWithoutFeature from "../../../utils/schemaWithoutFeature";

/**
 * @file Admin form that creates and edits an asset type, saved through the /asset-types endpoints.
 * It shows every field of the asset type schema in labelled groups, but not `_hid`, `type`,
 * `fields` (a saved asset type has a manager for its metadata fields next to the form) and
 * `feature`.
 */

/**
 * Group the AssetType schema fields into labelled, single-column fieldsets so
 * the properties form reads as logical sections instead of a flat list. Any
 * field not placed by a group still renders (schema-drift safe).
 */
function buildAssetTypeFormLayout(schema: ISchema): LayoutField {
    const hidByName: Record<string, string> = {};
    for (const [name, field] of Object.entries(schema)) {
        if (field?._hid) hidByName[name] = String(field._hid);
    }

    const slots: ILayoutSlotMapping[] = [];
    const elements: ILayoutElement[] = [];
    const used = new Set<string>();

    const pushGroup = (id: string, label: string, fieldNames: string[]) => {
        const available = fieldNames.filter((n) => hidByName[n]);
        if (available.length === 0) return;
        available.forEach((n) => used.add(n));
        elements.push({
            fieldset: {
                id,
                props: {
                    label,
                    region: { id: `region-${id}`, layout: "stack", gap: "sm", elements: [{ slot: { id } }] },
                },
            },
        });
        for (const name of available) slots.push({ slotId: id, element: { field: { fieldReference: hidByName[name] } } });
    };

    pushGroup("general", "General", ["label", "name", "description", "bundle"]);
    pushGroup("allowed", "Allowed files", ["allowed"]);
    pushGroup("viewer", "Viewer", ["viewer"]);
    pushGroup("preview", "Preview app", ["previewApp"]);
    pushGroup("retention", "Versioning & limits", ["versioning", "constraints"]);

    const rest = Object.keys(schema).filter((n) => hidByName[n] && !used.has(n));
    if (rest.length > 0) pushGroup("more", "More", rest);

    return [{
        layout: {
            _hid: "", type: "layout", bundle: "", name: "assetTypeFormLayout", label: "Asset Type Form Layout",
            root: { id: "root", layout: "stack", gap: "md", elements },
        },
        slots,
    }];
}

const AssetTypeForm = () => {
    const contentId = useDataContextById<{ _hid: string; contentId: string }>("contentId")?.contentId;
    return <AssetTypeFormLoader contentId={contentId} />;
};

const AssetTypeFormLoader = ({ contentId }: { contentId?: string }) => {
    const t = useT();
    const { data: schemaLoaded, isLoading } = useConfiguration<{ schema: ISchema; filterSchema: ISchema }>("/asset-types/schema");
    const { data: values, remove: removeValues } = useConfiguration<IValues>(contentId ? `/asset-types/${contentId}` : undefined);
    const actionRef = useRef<FormActionRef>(null);
    const [saving, setSaving] = useState(false);
    const { backOne } = useTabNavigate();
    const { addMessage } = useSystemLogMessage();
    // A copy, built once per loaded schema: schemaWithoutFeature says why the Form needs one object.
    const schema = useMemo(() => {
        if (!schemaLoaded) return undefined;
        // Without `feature`, so the group "More" shows no input for it. A delivery or the yml
        // sets it, and a save never changes it: the field is protected and an update keeps
        // the stored value.
        const copy = schemaWithoutFeature(schemaLoaded.schema);
        delete copy._hid;
        delete copy.type;
        // Author-defined metadata fields are edited through a dedicated field
        // builder (separate concern), not this properties form. Drop them here so
        // the plain keyValue widget doesn't surface — the value is preserved on
        // submit below so editing the properties never wipes existing fields.
        delete copy.fields;
        return copy;
    }, [schemaLoaded]);

    if (!schema || isLoading) {
        return <LoadingConfiguration />;
    }

    return <Section>
        <SectionHeader
            title={contentId ? "Edit Asset Type" : "New Asset Type"}
            actions={
                <Button
                    startIcon={<SaveIcon />}
                    onClick={() => {
                        if (actionRef.current) {
                            setSaving(true);
                            actionRef.current.saved((success) => {
                                if (success) {
                                    setSaving(false);
                                    backOne();
                                } else {
                                    setSaving(false);
                                }
                            });
                        }
                    }}
                    loading={saving}
                >
                    {contentId ? t("Update") : t("Save")}
                </Button>
            }
        />
        <SectionContent>
          <Box sx={{ display: "flex", gap: 2, alignItems: "flex-start" }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
            {((contentId && values) || contentId === undefined) && <Form
                hid={"Form.6b0000000000000000000156"}
                name="assetTypeForm"
                schema={schema}
                layouts={buildAssetTypeFormLayout(schema)}
                values={values}
                actionRef={actionRef}
                onSubmit={async (submitted, dispatch) => {
                    const { _hid: _ignoredHid, ...rest } = submitted;
                    const valuesToSend: Record<string, unknown> = { ...rest };
                    // Preserve the existing metadata field definitions — they are
                    // not part of this form, and the config writer would drop a
                    // missing key.
                    if (values?.fields !== undefined) {
                        valuesToSend.fields = values.fields;
                    }

                    try {
                        if (!contentId) {
                            await Axios.post(`${Config.backend_uri}/asset-types`, valuesToSend);
                            addMessage(clientMessage({ title: t("Asset type"), message: t("Saved a new asset type"), variant: "success" }));
                        } else {
                            await Axios.put(`${Config.backend_uri}/asset-types/${contentId}`, valuesToSend);
                            addMessage(clientMessage({ title: t("Asset type"), message: t("Updated asset type"), variant: "success" }));
                            removeValues();
                        }
                    } catch (error) {
                        const response = (error as { response?: { data?: { name?: string; path?: FieldPath; errorText?: string } } }).response;
                        if (response?.data?.name === "ValidationError" && response.data.path) {
                            dispatch({ type: "SHOW_ERROR", fieldPath: response.data.path });
                            dispatch({ type: "SET_ERROR", fieldPath: response.data.path, error: response.data.errorText ?? "" });
                        }
                        throw error;
                    }
                }}
            />}
            </Box>

            {/* Metadata field manager gets the whole right column (40% width,
                natural height) — only for an existing asset type (needs a
                persisted hid to link new fields into). */}
            {contentId && values && (
                <Box sx={{ width: "40%", flexShrink: 0 }}>
                    <AssetTypeFieldsOverview assetType={values} onChanged={() => removeValues()} />
                </Box>
            )}
          </Box>
        </SectionContent>
    </Section>;
};

export default AssetTypeForm;
