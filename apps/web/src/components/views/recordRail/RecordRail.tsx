import type { FormActionRef } from "../../forms/FormAction";
import type { FieldPath, IEntity, IForm, IMenu, IValues } from "herp-types";
import type { ReactElement, ReactNode } from "react";
import { Alert, Skeleton } from "herp-ui";
import { useEffect, useMemo, useRef, useState } from "react";

import axios from "axios";
import Config from "../../../Config";
import Form from "../../forms/Form";
import ViewKanbanItemActions from "../kanban/ViewKanbanItemActions";
import AutoSaveStatus from "../../../ui/components/AutoSaveStatus";
import useContentById, { isNotFoundError } from "../../../utils/useContentById";
import T, { useT } from "../../translation/Translation";
import useBundleDirectory from "../../../utils/useBundleDirectory";
import { contentPathOf } from "../../../utils/bundleDirectory";
import { DataContextProvider } from "../../../app/dataContext/DataContext";
import { PageAreaTargetProvider, type PageAreaTargets } from "../../../ui/section/PageAreaTargetContext";
import { SIDEBAR_RAIL_PAGE_SECTION, SidebarRailFrame } from "../../layout/LayoutSidebarRail";
import { changedValues, recordRailKey } from "./recordRailForm";
import styles from "./RecordRail.module.css";

/**
 * @file The record a person chose in a view, shown in the sidebar rail of the view. The kanban uses
 * it for its chosen card. The planner and the calendar will use it for a chosen entry.
 * The record shows in the form it gets. The form has no page of its own here. Its page is the first
 * rail section "Edit", with the save status above it and the item actions as a ⋮ menu beside the
 * title. The sections of the form layout's own rail follow. The record saves 1.2 seconds after the
 * last change. A save sends only the fields the person changed. The form keeps the values it started
 * with, so a field that changed outside the form (a planner or kanban drop of the open card) is not
 * written back with its old value. A save without a change sends nothing.
 * While the record loads, or when it cannot load, the rail has the section "Edit" alone.
 * It saves under the bundle name of the entity, so the form shows once that name is known.
 * Another record starts a fresh rail. Another form for the same record keeps the rail and a change
 * that waits for its save. The rail knows no view type. It gets everything by props.
 *
 * A view with records of several entities gives the rail the form, the entity and the item actions
 * of the clicked record's own source. The calendar does this. Each source has its own `editForm`
 * and `itemActions`, so the form and the ⋮ menu switch with the source of the clicked entry. A
 * record of another entity has another hid, so it starts a fresh rail. But two sources can have the
 * same entity and show the same record. Then the rail stays, and only the form and the ⋮ menu
 * switch. Before an entry is chosen, the view shows RecordRailStrip with the form of its first source.
 * A view that wants a fresh rail for each form or source puts the form hid or the source key into
 * its own mount key, for example `<RecordRail key={getHid(form._hid)} … />`. Then a new form drops
 * a change that still waits for its save, as a new record does.
 *
 * In the preview of the view designer the rail is read only (`readOnly`, decision 23): it shows the
 * record, but its controls are off, as on a page whose record may not be updated, and it saves nothing.
 */

/** The answer of the api to a value the schema refuses. */
type ValidationErrorAnswer = { name: string; type: string; path: FieldPath; message: string; schemaName: string; errorText: string };

export type RecordRailProps = {
    /** The form the record shows in. Its layout's rail gives the sections after "Edit". It may change
     *  with the record, e.g. a calendar has a form per source. A new form alone keeps the rail. */
    form: IForm;
    /** The entity of the record. Its fields are the schema of the form. */
    entity: IEntity;
    /** The hid of the chosen record. */
    contentId: string;
    /** The place of the rail beside the view. It is `null` while the place is not attached. */
    target: HTMLElement | null;
    /** The actions of the record, as a ⋮ menu beside the title "Edit". No menu without actions. */
    itemActions?: IMenu[];
    /** Shows the record with its controls off and never saves, e.g. in the preview of the view designer. */
    readOnly?: boolean;
};

export default function RecordRail(props: RecordRailProps): ReactElement {
    // Another record gets a fresh rail. So nothing of the record before stays: no save status, no
    // save that still waits, no old contentId in the data context. The same record in another form
    // keeps its rail, as the kanban always did. So a change that waits still saves. See the @file
    // comment for a view that wants a fresh rail for each form.
    return <RecordRailOfRecord key={props.contentId} {...props} />;
}

function RecordRailOfRecord(props: RecordRailProps): ReactElement {
    const { form: configuration, contentId, entity, target, itemActions, readOnly } = props;
    const t = useT();
    const actionRef = useRef<FormActionRef>(null);
    const [saveStatus, setSaveStatus] = useState<"unsaved" | "saving" | "saved">("saved");
    const changeTimeout = useRef<ReturnType<typeof setTimeout>>();
    const {data: loadedValues, error: loadError} = useContentById(contentId);
    const { nameOf } = useBundleDirectory();
    // Empty until the bundle name is known. The form shows only then.
    const contentPath = useMemo(() => contentPathOf(configuration.entity, nameOf), [configuration.entity, nameOf]);
    // The values the form started with, and after a save what the rail saved. A save sends the difference.
    const startValues = useRef<IValues>();

    // Clear timeout when unmounting
    useEffect(() => () => {
        if (changeTimeout.current) clearTimeout(changeTimeout.current);
    }, []);

    // The rail is remembered under the form's layout, as the rail of a page is.
    const railKey = recordRailKey(configuration);
    // What the form's layout gets as its page host: the rail place, and the page as the rail's first
    // section with the save status above it and the record's actions as a menu beside its title.
    const targets = useMemo<PageAreaTargets>(() => ({
        sidebarRail: target,
        // a read-only rail turns off every control in the rail, like a record that may not be updated
        disabled: readOnly,
        railPage: {
            storageKey: railKey,
            title: t("Edit"),
            icon: "edit",
            header: <div className={styles.railHeader}>
                <AutoSaveStatus
                    status={saveStatus === "unsaved" ? "changed" : saveStatus === "saved" ? "unchanged" : "saving"}
                />
            </div>,
            // The record's actions: the same ⋮ menu an entry of the view has, beside the section's title.
            action: loadedValues && itemActions && itemActions.length > 0
                ? <ViewKanbanItemActions actions={itemActions} item={loadedValues} size="small" />
                : undefined,
        },
    }), [target, railKey, t, saveStatus, loadedValues, itemActions, readOnly]);

    /** The rail with the section "Edit" alone, for the time there is no form to render it. */
    const railWith = (content: ReactNode) => <SidebarRailFrame
        storageKey={railKey}
        target={target}
        sections={[{ id: SIDEBAR_RAIL_PAGE_SECTION, title: t("Edit"), icon: "edit", children: content }]}
    />;

    // RECORD MISSING / NOT LOADABLE
    if (loadError) {
        return railWith(<div className={styles.notice}>
            <Alert severity="warning" variant="outlined">
                <T>{isNotFoundError(loadError) ? "The record no longer exists." : "The record could not be loaded."}</T>
            </Alert>
        </div>);
    }

    // LOADING
    if (!loadedValues || !contentPath) {
        return railWith(<div className={styles.loading}>
            {Array.from(Array(8).keys()).map((row) => <Skeleton key={row} variant="rectangular" height={48} />)}
        </div>);
    }

    // DISPLAY FORM
    // The form takes its values once, when it mounts.
    if (!startValues.current) startValues.current = loadedValues;
    // The rail is mounted tab-independently by the view, so it carries no contentId from the tab.
    // Publish the chosen record's contentId into its own context layer so context-aware layout
    // elements (e.g. a Timeline in the rail) resolve the chosen record. The form fields read
    // values by prop.
    return <DataContextProvider
        contextName="view-sidebar"
        initialData={{ contentId: { values: { _hid: "", contentId }, schema: {} } }}
    >
        <PageAreaTargetProvider value={targets}>
            {/* The form's page renders in the rail. What the form leaves here (its empty box) is
                hidden, else it sits beside the view and pushes it aside. No save button of the
                form's own either: the record saves by itself a moment after each change. */}
            <div hidden>
                <Form
                    appliesOnChange
                    showSaveButton={false}
                    hid={configuration._hid}
                    name={configuration.name}
                    schema={entity.fields}
                    layouts={configuration.layouts}
                    actionRef={actionRef}
                    values={loadedValues}
                    onChange={() => {
                        if (readOnly) return;
                        setSaveStatus("unsaved");
                        if (changeTimeout.current) clearTimeout(changeTimeout.current);
                        changeTimeout.current = setTimeout(() => {
                            if (actionRef.current)  actionRef.current.saved()
                        }, 1200);
                    }}
                    onSubmit={async (values, dispatch) => {
                        if (readOnly) return;
                        const valuesToSend = changedValues(values, startValues.current);
                        if (Object.keys(valuesToSend).length === 0) {
                            setSaveStatus("saved");
                            return;
                        }

                        try {
                            // update content
                            setSaveStatus("saving");
                            const result = await axios.put(`${Config.backend_uri}/${contentPath}/${contentId}`, valuesToSend);
                            startValues.current = { ...startValues.current, ...valuesToSend } as IValues;
                            if (result.data._hid) {
                                setSaveStatus("saved");
                            }

                        } catch (e) {
                            const answer = (e as { response?: { data?: Partial<ValidationErrorAnswer> } }).response?.data;
                            if (answer?.name === "ValidationError") {
                                const validationError = answer as ValidationErrorAnswer;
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
                />
            </div>
        </PageAreaTargetProvider>
    </DataContextProvider>;
}
