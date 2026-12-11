import type { FormActionRef } from "../../../../components/forms/FormAction";
import { Select, Text, type SelectOption } from "herp-ui";
import type { ITimeline, ITimelineEntry, IEntity, ISchema, IValues, LayoutField } from "herp-types";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAtomValue } from "jotai";
import Axios from "axios";
import Config from "../../../../Config";
import { queryClient } from "../../../../Initializer";
import Form from "../../../../components/forms/Form";
import { getSchemaValidation } from "../../../../components/forms/SchemaValidator";
import { FormProvider } from "../../../../components/forms/formContext/Provider";
import { userAtom } from "../../../../components/user/UserContext";
import { menusAtom } from "../../../../components/menus/MenuContext";
import { ActionsList } from "../views/viewSidebar/ActionsList";
import { extractActionHids } from "../views/viewSidebar/extractActionHids";
import LayoutTimeline from "../../../../components/timeline/LayoutTimeline";
import { LayoutFieldsetRaw } from "../../../../components/layout/components/LayoutFieldset";
import T, { useT } from "../../../../components/translation/Translation";
import LoadingConfiguration from "../../../../ui/loadingIndicators/LoadingConfiguration";
import Section from "../../../../ui/section/Section";
import SectionContent from "../../../../ui/section/SectionContent";
import SectionHeader from "../../../../ui/section/SectionHeader";
import useConfiguration from "../../../../utils/useConfiguration";
import useContent from "../../../../utils/useContent";
import { getHid, isHidOrTempId, getLabel } from "../../../../utils/helper";
import useBundleDirectory from "../../../../utils/useBundleDirectory";
import { contentPathOf } from "../../../../utils/bundleDirectory";
import generateTemporaryHid from "../../../../utils/generateTemporaryHid";
import { useDataContextById } from "../../../../app/dataContext/DataContext";
import { useSystemLogMessage } from "../../../../components/systemLogMessages/SystemLogMessagesContext";
import { randomId } from "../../../../components/systemLogMessages/utils";
import { DesignerSaveButton, DesignerToolbar } from '../_shared/toolbar/DesignerToolbar';
import styles from "./TimelineDesigner.module.css";

/**
 * @file Admin designer for timeline configurations. Imports FormProvider from the formContext
 * Provider module directly, which keeps the production build free of a circular chunk dependency.
 * The preview lists records of the target entity under the bundle name from the bundle directory;
 * the record picker is the herp-ui Select, the panes and the preview frame are styled in
 * TimelineDesigner.module.css.
 */

const PREVIEW_FORM_HID = generateTemporaryHid("Form");

/**
 * TimelineDesigner — edits a timeline configuration. Two panes:
 *   - left: a LIVE preview. The in-progress (unsaved) config + the chosen example
 *     record are POSTed to `/timelines/preview`, which returns a capped feed
 *     (2 per source). That config + feed are handed to the runtime
 *     `LayoutTimeline` as overrides, so edits show instantly without saving.
 *   - right: the configuration form (sources, plug-ins, actions). Saving PUTs to
 *     `/timelines/:id` to persist.
 *
 * Simpler than the DisplayDesigner: a timeline only plugs in modules, so there
 * is no field palette / element placer — just the config form and the preview.
 */
export default function TimelineDesigner() {
    const hid = useDataContextById<{ _hid: string; contentId: string }>("contentId")?.contentId;
    const { data: timeline } = useConfiguration<ITimeline>(isHidOrTempId(hid) ? `/timelines/${hid}` : undefined);
    const { data: schemaLoaded } = useConfiguration<{ schema: ISchema }>("/timelines/schema");

    if (!hid || !timeline || !schemaLoaded) return <LoadingConfiguration />;

    return <TimelineDesignerInner hid={hid} timeline={timeline} schema={schemaLoaded.schema} />;
}

function TimelineDesignerInner({ hid, timeline, schema }: { hid: string; timeline: ITimeline; schema: ISchema }) {
    const t = useT();
    const { addMessage } = useSystemLogMessage();
    const formRef = useRef<FormActionRef>(null);

    // The in-progress config (right form) + selected preview record (left).
    const [liveConfig, setLiveConfig] = useState<ITimeline>(timeline);
    const [contentId, setContentId] = useState<string>("");
    const [previewFeed, setPreviewFeed] = useState<ITimelineEntry[] | undefined>(undefined);
    const [previewInvalid, setPreviewInvalid] = useState(false);
    // `actions` (menu buttons above the comment input) are edited via the shared
    // ActionsList chooser (pick existing + create), not the generic form field.
    const allMenus = useAtomValue(menusAtom);
    const [actions, setActions] = useState<string[]>(() => extractActionHids(timeline.actions as never));

    // Right pane: the config form schema — identity/wiring + actions are handled
    // outside the generic form.
    const configSchema = useMemo(() => {
        const s = { ...schema };
        delete s._hid;
        delete s.type;
        delete s.bundle;
        delete s.target;
        delete s.actions;
        return s;
    }, [schema]);

    // Two-column form layout: left column = general identity + a "Pagination &
    // collapse" fieldset; right column = the sources. Slots map to fields by hid
    // (pulled from the loaded schema), like a saved form layout.
    const configLayouts = useMemo(() => {
        const fieldHid = (name: string): string => getHid((schema[name] as { _hid?: unknown } | undefined)?._hid) || "";
        const slotFor = (name: string) => ({ slotId: name, element: { field: { fieldReference: fieldHid(name) } } });
        const fs = (id: string, label: string, region: object) => ({ fieldset: { id, props: { label, region } } });
        const stack = (id: string, elements: object[]) => ({ id, layout: "stack", gap: "sm", elements });
        return [{
            layout: {
                _hid: generateTemporaryHid("Layout"),
                type: "layout",
                bundle: getHid(timeline.bundle) || String(timeline.bundle ?? ""),
                name: "timelineConfigLayout",
                root: {
                    id: "root",
                    layout: "grid",
                    columns: [{ span: 5 }, { span: 7 }],
                    gap: "md",
                    elements: [
                        { region: stack("left", [
                            fs("fs-general", "General", stack("r-general", [
                                { slot: { id: "name" } }, { slot: { id: "label" } }, { slot: { id: "description" } },
                            ])),
                            fs("fs-collapse", "Pagination & collapse", {
                                id: "r-collapse", layout: "grid", columns: [{ span: 6 }, { span: 6 }], gap: "sm",
                                elements: [
                                    { slot: { id: "pageSize" } }, { slot: { id: "collapseThreshold" } },
                                    { slot: { id: "collapseVisibleBefore" } }, { slot: { id: "collapseVisibleAfter" } },
                                ],
                            }),
                        ]) },
                        { region: stack("right", [
                            fs("fs-sources", "Sources", stack("r-sources", [{ slot: { id: "sources" } }])),
                        ]) },
                    ],
                },
            },
            slots: ["name", "label", "description", "pageSize", "collapseThreshold", "collapseVisibleBefore", "collapseVisibleAfter", "sources"].map(slotFor),
        }];
    }, [schema, timeline.bundle]);

    // Live preview: debounce config/record changes, then ask the preview endpoint
    // to build a capped feed from the unsaved config. Only fire when the config is
    // valid (yup from the timeline schema) so an in-progress source doesn't trigger
    // a useless request; render only on success (2xx), keeping the last good feed.
    useEffect(() => {
        if (!isHidOrTempId(contentId)) { setPreviewFeed(undefined); return; }
        const previewConfig = { ...liveConfig, actions, type: "timeline", target: timeline.target, bundle: timeline.bundle };
        try {
            getSchemaValidation(schema).validateSync(previewConfig);
        } catch {
            setPreviewInvalid(true);
            return; // incomplete config — leave the previous feed in place
        }
        setPreviewInvalid(false);
        const handle = setTimeout(async () => {
            try {
                const res = await Axios.post<{ data: ITimelineEntry[] }>(`${Config.backend_uri}/timelines/preview`, {
                    config: previewConfig,
                    parentHid: contentId,
                    limitPerSource: 2,
                });
                setPreviewFeed(res.data?.data ?? []); // only render on success
            } catch (e) {
                console.log("Error building timeline preview", e);
            }
        }, 400);
        return () => clearTimeout(handle);
    }, [liveConfig, contentId, actions, timeline.target, timeline.bundle, schema]);

    const save = async (values: IValues) => {
        try {
            await Axios.put(`${Config.backend_uri}/timelines/${hid}`, { ...values, actions });
            // Refresh any cached timeline lists (e.g. the per-entity overview).
            queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey?.[0] ?? "").startsWith("/timelines") });
            addMessage({
                id: randomId(),
                title: timeline.label || t("Timeline"),
                message: t("Saved"),
                category: "data",
                variant: "success",
                readableOnUi: true,
                source: "client",
                timestamp: new Date().toISOString(),
            });
        } catch (e) {
            console.log("Error saving timeline", hid, e);
            addMessage({
                id: randomId(),
                title: timeline.label || t("Timeline"),
                message: t("Could not save the timeline"),
                category: "data",
                variant: "error",
                readableOnUi: true,
                source: "client",
                timestamp: new Date().toISOString(),
            });
        }
    };

    return <Section>
        <SectionHeader
            title={timeline.label || t("Timeline Designer")}
            actions={<DesignerToolbar><DesignerSaveButton onClick={() => formRef.current?.saved()} /></DesignerToolbar>}
        />
        <SectionContent>
            <div className={styles.panes}>
                <div className={styles.previewPane}>
                    <TimelinePreview
                        hid={hid}
                        timeline={timeline}
                        contentId={contentId}
                        onContentIdChange={setContentId}
                        configOverride={liveConfig}
                        feedOverride={previewFeed}
                        invalid={previewInvalid}
                    />
                </div>
                <div className={styles.configPane}>
                    <Form
                        hid={`timelineConfig:${hid}`}
                        key={`timelineConfig:${hid}`}
                        name="timelineConfiguration"
                        schema={configSchema}
                        layouts={configLayouts as unknown as LayoutField}
                        values={timeline}
                        onChange={(values) => setLiveConfig(values as ITimeline)}
                        onSubmit={save}
                        actionRef={formRef}
                    />
                    {/* Actions use the specialised chooser (pick existing + create a
                        menu), which a generic form field can't do — so they live
                        outside the <Form>, wrapped in a matching fieldset. */}
                    <div className={styles.actions}>
                        <LayoutFieldsetRaw _hid="" label={t("Actions")}>
                            <ActionsList
                                bundle={getHid(timeline.bundle) || String(timeline.bundle ?? "")}
                                entityHid={getHid(timeline.target) || undefined}
                                actions={actions}
                                onActionsChange={setActions}
                                allMenus={allMenus}
                                title=""
                                subtitle="Buttons shown above the comment input."
                                suggestedActionKind="link"
                            />
                        </LayoutFieldsetRaw>
                    </div>
                </div>
            </div>
        </SectionContent>
    </Section>;
}

/**
 * Left pane preview. Loads example records of the target entity for the content
 * switcher, then renders the runtime LayoutTimeline against the chosen record
 * (its `_hid` supplied via a minimal form context) using the in-progress config
 * + preview feed handed down from the designer. Exported for its spec.
 */
export function TimelinePreview({ hid, timeline, contentId, onContentIdChange, configOverride, feedOverride, invalid }: {
    hid: string;
    timeline: ITimeline;
    contentId: string;
    onContentIdChange: (id: string) => void;
    configOverride: ITimeline;
    feedOverride?: ITimelineEntry[];
    invalid?: boolean;
}) {
    const t = useT();
    const user = useAtomValue(userAtom);

    const targetHid = getHid(timeline.target);
    const { data: entity } = useConfiguration<IEntity>(isHidOrTempId(targetHid) ? `/entities/${targetHid}` : undefined);
    // The entity keeps its bundle as a hid. The bundle directory gives the bundle name of the
    // list path, which stays empty until the name is known.
    const { nameOf } = useBundleDirectory();
    const contentPath = entity ? contentPathOf(entity, nameOf) : "";
    const listPath = contentPath ? `/${contentPath}` : undefined;
    const { data: list, isFetching } = useContent<IValues>(listPath);

    const records = useMemo(() => list?.data ?? [], [list]);
    const recordOptions = useMemo<SelectOption[]>(() => records.map((record) => {
        const id = String(record._hid);
        return { value: id, label: getLabel(record) || id };
    }), [records]);

    // Default to the first record once the list arrives.
    useEffect(() => {
        if (!contentId && records.length > 0) onContentIdChange(String(records[0]._hid));
    }, [records, contentId, onContentIdChange]);

    return <div className={styles.preview}>
        <div className={styles.recordRow}>
            <Text variant="body2" color="muted"><T>Preview record</T>:</Text>
            <Select
                className={styles.recordSelect}
                size="small"
                label={t("Preview record")}
                hideLabel
                value={contentId || null}
                onValueChange={(id) => onContentIdChange(id ?? "")}
                options={recordOptions}
                placeholder={isFetching ? t("Loading…") : records.length === 0 ? t("No records") : undefined}
                disabled={records.length === 0}
            />
            {invalid && (
                <Text variant="caption" color="warning">
                    <T>Config incomplete — preview shows the last valid state.</T>
                </Text>
            )}
        </div>

        {isHidOrTempId(contentId)
            ? <FormProvider
                // FormProvider seeds its context once; remount on record change so
                // the preview's parent _hid actually updates.
                key={contentId}
                name="timelinePreview"
                _hid={PREVIEW_FORM_HID}
                schema={{}}
                values={{ _hid: contentId, _preview: true } as IValues}
                user={user}
            >
                <LayoutTimeline configurationId={hid} configOverride={configOverride} feedOverride={feedOverride} />
            </FormProvider>
            : <Text variant="body2" color="muted">
                <T>Pick a record to preview the timeline.</T>
            </Text>}
    </div>;
}
