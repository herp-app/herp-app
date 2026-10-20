import type { FieldPath, HerpId, IEntity, IFieldsInputWidgetProps, ILayout, ILayoutElement, ILayoutSlotMapping, ISchema, IValues, LayoutField } from 'herp-types';
import type { FormActionRef } from "../../../components/forms/FormAction";
import { referencedContent } from "herp-context";
import { useQueryClient } from "@tanstack/react-query";
import { usePublishContext } from "../../../app/dataContext/usePublishContext";
import { expandReferenceSchema, REFERENCE_EXPAND_DEPTH } from "../../../utils/expandReferenceSchema";
import { getHid } from "../../../utils/helper";
import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import useConfiguration from "../../../utils/useConfiguration";
import Form from "../../../components/forms/Form";
import { useDataContextById, DataContextProvider } from "../../../app/dataContext/DataContext";
import { ConfigContext } from "../../../app/dataContext/ConfigContext";
import { useEffect, useRef, useState, type ComponentType } from "react";
import { LoadingButton } from "@mui/lab";
import SaveIcon from '@mui/icons-material/Save';
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import { useT } from "../../../components/translation/Translation";
import Axios from "axios";
import Config from "../../../Config";
import { useSetAtom } from "jotai";
import { addNotificationAtom } from "../../../components/notifications/NotificationContext";
import type { IFormOverrides } from "../../../components/forms/FormInterfaces";
import MenuReferenceWidget from '../designer/_shared/widget/MenuReferenceWidget';

/**
 * @file Admin form for creating and editing an entity configuration (two columns: configuration and
 * search settings), saved through the /entities endpoints. Per-field overrides give `defaultMenu`
 * the MenuReferenceWidget tree chooser and `defaultReferenceLabel` the DataInput pill picker.
 */

/** Per-field form overrides: the `defaultMenu` reference gets the menu-tree
 *  chooser instead of the generic reference autocomplete, and
 *  `defaultReferenceLabel` gets the DataInput pill picker — it is the only field
 *  here that holds an expression, so DataInput is enabled for that path alone
 *  rather than form-wide. */
const ENTITY_FORM_OVERRIDES: IFormOverrides = {
    // Cast: MenuReferenceWidget is typed for a string Menu-reference value, which
    // is narrower than the override registry's generic widget props.
    componentByPath: [[/^defaultMenu$/, MenuReferenceWidget as unknown as ComponentType<IFieldsInputWidgetProps<unknown>>]],
    dataInputByPath: [[
        /^defaultReferenceLabel$/,
        {
            allowDataInput: true,
            // The template is resolved against the referenced document only —
            // host-scope keys would resolve to nothing wherever the label is
            // rendered, so the picker offers just `referencedContent`.
            scope: { contextKeys: [/^referencedContent$/], pillTypes: ['context'] },
            scopeMerge: 'replace',
        },
    ]],
};

/**
 * Publishes the edited entity's own fields as `referencedContent`, the key the
 * reference display widgets resolve `defaultReferenceLabel` against at runtime.
 * Reference fields are expanded a few levels deep so the picker also offers
 * chained paths (`/customer/name`), matching what the widget config offers.
 */
function EntityFieldsContext({ fields }: { fields?: ISchema }) {
    // `setContext`, not `setSchema`: the latter only patches a key that already
    // exists in the instance, so a schema-only publish would silently do
    // nothing. There is no example document here — the picker offers the paths
    // from the schema alone.
    const { setContext } = usePublishContext(referencedContent);
    const queryClient = useQueryClient();

    useEffect(() => {
        if (!fields || Object.keys(fields).length === 0) return;
        let cancelled = false;
        const fetchEntity = async (bundle: string, entity: string): Promise<IEntity | undefined> => {
            try {
                return await queryClient.fetchQuery<IEntity>({
                    queryKey: [`/entities/${bundle}/${entity}`],
                    staleTime: 1000 * 60 * 5,
                });
            } catch {
                return undefined;
            }
        };
        (async () => {
            const expanded = await expandReferenceSchema(fields, REFERENCE_EXPAND_DEPTH, new Set(), fetchEntity);
            if (!cancelled) setContext({}, expanded);
        })();
        return () => { cancelled = true; };
    }, [fields, queryClient, setContext]);

    return null;
}

const FORM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
/** Left column: the general configuration of the entity. */
const CONFIG_FIELDS = ["label", "name", "description", "bundle", "defaultMenu", "defaultDisplay", "defaultReferenceLabel", "disableTenantScope", "disableVersionSnapshot", "disableVersion"];
/** Right column: search indexing settings (the `search` document field). */
const SEARCH_FIELDS = ["search"];

/**
 * Build a 2-column layout for the entity form: left = configuration, right =
 * search settings, each in its own fieldset. Slots reference fields by the
 * `_hid` from the FETCHED schema — system fields carry stable hids, inline
 * fields (defaultMenu / defaultDisplay / search) get a per-run hid, and reading
 * it from the same schema we render keeps slot ↔ field binding consistent.
 * Returns undefined (→ Form falls back to its default stacked render) if no
 * fields resolve.
 */
function buildEntityFormLayout(schema: ISchema): LayoutField | undefined {
    const slots: ILayoutSlotMapping[] = [];
    const place = (names: string[]): ILayoutElement[] => {
        const elements: ILayoutElement[] = [];
        for (const name of names) {
            const field = schema[name] as { _hid?: unknown } | undefined;
            const hid = field?._hid ? getHid(field._hid as Parameters<typeof getHid>[0]) : undefined;
            if (!hid) continue;
            slots.push({ slotId: name, element: { field: { fieldReference: hid as unknown as HerpId } } });
            elements.push({ slot: { id: name } });
        }
        return elements;
    };
    const configElements = place(CONFIG_FIELDS);
    const searchElements = place(SEARCH_FIELDS);
    if (!configElements.length && !searchElements.length) return undefined;

    const layout: ILayout = {
        _hid: "Layout.entityForm" as unknown as IValues["_hid"],
        type: "layout",
        bundle: FORM_BUNDLE,
        name: "entityForm",
        label: "Entity",
        root: {
            id: "root",
            layout: "grid",
            columns: [{ span: 6 }, { span: 6 }],
            gap: "md",
            elements: [
                { fieldset: { id: "fs-config", props: { label: "Configuration", variant: "card", collapsible: false, region: { id: "r-config", layout: "stack", gap: "sm", elements: configElements } } } },
                { fieldset: { id: "fs-search", props: { label: "Search settings", variant: "card", collapsible: false, region: { id: "r-search", layout: "stack", gap: "sm", elements: searchElements } } } },
            ],
        },
    };
    return [{ layout, slots }];
}

type Props = {

}

const EntityForm= (props: Props) => {
    const contentId = useDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId;
    return <EntitiesFormLoader {...props} contentId={contentId} />

}

const EntitiesFormLoader= (props: Props & {contentId?: string}) => {
    const t = useT();
    const { contentId } = props;
    let {data: schema} = useConfiguration<{schema: ISchema, filterSchema: ISchema}>("/entities/schema");
    // remove fields from schema that will be filled from the backend and there is no need to do this in the frontend
    if (schema) {
        delete schema.schema.fields;
        delete schema.schema._hid;
        delete schema.schema.type;
    }
    const {data: values, remove: removeValues} = useConfiguration<IValues>(contentId ? `/entities/${contentId}` : undefined);
    const actionRef = useRef<FormActionRef>(null);
    const [saving, setSaving] = useState(false);
    const { backOne } = useTabNavigate();
    const notify = useSetAtom(addNotificationAtom);
    // 2-column layout: configuration (left) + search settings (right), each in
    // its own fieldset. Built from the fetched schema's field hids.
    const layouts = schema ? buildEntityFormLayout(schema.schema) : undefined;

    return <Section>
        <SectionHeader
            title="Edit Entity"
            subtitle="Edit the entity"
            actions={
                <>
                    <LoadingButton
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
                        loadingPosition="start"
                    >
                        {contentId ? t("Update") : t("Save")}
                    </LoadingButton>
                </>
            }
        />
        <SectionContent>
                {/* The entity's own fields are published as `referencedContent`
                    so the pill picker on `defaultReferenceLabel` offers exactly
                    what the reference display widgets resolve the template
                    against at runtime — same key, same paths. */}
                <ConfigContext provides={[referencedContent]}>
                <DataContextProvider contextName="entityForm">
                <EntityFieldsContext fields={values?.fields as ISchema | undefined} />
                {schema && ((contentId && values) || contentId === undefined) && <Form
                    hid={"Form.63be9dfb386cd6c650ae61c5"}
                    name="entityForm"
                    schema={schema.schema}
                    values={values}
                    layouts={layouts}
                    actionRef={actionRef}
                    overrides={ENTITY_FORM_OVERRIDES}
                    onSubmit={async (values, dispatch) => {
                        let valuesToSend: any = {
                            ...values,
                        }
                        delete valuesToSend._hid;

                        try {
                            // Create Content
                            if (!contentId) {
                                await Axios.post(`${Config.backend_uri}/entities`, valuesToSend);
                                notify({
                                    title: "Entity",
                                    message: `Saved a new entity`,
                                })
                            }

                            // update content
                            if (contentId) {
                                await Axios.put(`${Config.backend_uri}/entities/${contentId}`, valuesToSend);
                                notify({
                                    title: "Entity",
                                    message: `Updated data`,
                                });
                                removeValues();
                            }
                        } catch (e: any) {
                            if (e.response.data.name === "ValidationError") {
                                const validationError: {name: string, type: string, path: FieldPath, message: string, schemaName: string, errorText: string} = e.response.data;
                                dispatch({
                                    type: "SHOW_ERROR", 
                                    fieldPath: validationError.path,
                                });
                                dispatch({
                                    type: "SET_ERROR", 
                                    fieldPath: validationError.path,
                                    error: validationError.errorText,
                                });
                                throw e;
                            }

                            throw e;
                        }
                    }}
                />}
                </DataContextProvider>
                </ConfigContext>
        </SectionContent>
        
    </Section>;

}

export default EntityForm;
