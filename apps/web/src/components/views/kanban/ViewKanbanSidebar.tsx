import type { FormActionRef } from "../../forms/FormAction";
import { Alert, Skeleton } from "herp-ui";
import type { FieldPath, IEntity, IForm, IValues } from "herp-types";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import axios from "axios";
import Config from "../../../Config";
import Form from "../../forms/Form";
import { useAtomValue } from "jotai";
import { viewConfigAtom } from "../ViewContext";
import ViewKanbanItemActions from "./ViewKanbanItemActions";
import AutoSaveStatus from "../../../ui/components/AutoSaveStatus";
import useContentById, { isNotFoundError } from "../../../utils/useContentById";
import T, { useT } from "../../translation/Translation";
import useBundleDirectory from "../../../utils/useBundleDirectory";
import { contentPathOf } from "../../../utils/bundleDirectory";
import { DataContextProvider } from "../../../app/dataContext/DataContext";
import { PageAreaTargetProvider, type PageAreaTargets } from "../../../ui/section/PageAreaTargetContext";
import { SIDEBAR_RAIL_PAGE_SECTION, SidebarRailFrame } from "../../layout/LayoutSidebarRail";
import { kanbanRailKey } from "./kanbanRail";
import styles from "./ViewKanban.module.css";

/**
 * @file The chosen card of a kanban view in the view's sidebar rail: the record in the view's form,
 * saved a moment after each change. The form has no page of its own here. It gets the rail place and
 * asks for its page as the rail's first section "Edit" (`railPage`), with the save status above it
 * and the card's actions as a ⋮ menu beside the section's title; the sections of the form layout's own rail (e.g. the activity) follow,
 * rendered by the layout. Nothing of the form shows at the place it is mounted (beside the board).
 * While the record loads, and when it cannot be loaded, the rail is there
 * with the section "Edit" alone. It saves under the bundle name of the entity (`contentPathOf`), so
 * the form shows once that name is known.
 */

/** The answer of the api to a value the schema refuses. */
type ValidationErrorAnswer = { name: string; type: string; path: FieldPath; message: string; schemaName: string; errorText: string };

type Props = {
    form: IForm;
    entity: IEntity;
    handleClose?: () => void;
    contentId: string;
    /** The place of the rail right of the board; `null` while it is not attached. */
    railTarget: HTMLElement | null;
}

export default function ViewKanbanSidebar (props: Props) {
    const { form: configuration , contentId, entity, railTarget } = props;
    const t = useT();
    const actionRef = useRef<FormActionRef>(null);
    const [saveStatus, setSaveStatus] = useState<"unsaved" | "saving" | "saved">("saved");
    const changeTimeout = useRef<ReturnType<typeof setTimeout>>();
    const viewConfiguration = useAtomValue(viewConfigAtom);
    const {data: loadedValues, error: loadError} = useContentById(contentId);
    const { nameOf } = useBundleDirectory();
    // Empty until the bundle name is known. The form shows only then.
    const contentPath = useMemo(() => contentPathOf(configuration.entity, nameOf), [configuration.entity, nameOf]);

    // Clear timeout when unmounting
    useEffect(() => () => {
        if (changeTimeout.current) clearTimeout(changeTimeout.current);
    }, []);

    // The rail is remembered under the form's layout, as the rail of a page is.
    const railKey = kanbanRailKey(configuration);
    const itemActions = viewConfiguration.viewType.kanban?.itemActions;
    // What the form's layout gets as its page host: the rail place, and the page as the rail's first
    // section with the save status above it and the card's actions as a menu beside its title.
    const targets = useMemo<PageAreaTargets>(() => ({
        sidebarRail: railTarget,
        railPage: {
            storageKey: railKey,
            title: t("Edit"),
            icon: "edit",
            header: <div className={styles.railHeader}>
                <AutoSaveStatus
                    status={saveStatus === "unsaved" ? "changed" : saveStatus === "saved" ? "unchanged" : "saving"}
                />
            </div>,
            // The card's actions: the same ⋮ menu the card has, beside the section's title.
            action: loadedValues && itemActions && itemActions.length > 0
                ? <ViewKanbanItemActions actions={itemActions} item={loadedValues} size="small" />
                : undefined,
        },
    }), [railTarget, railKey, t, saveStatus, loadedValues, itemActions]);

    /** The rail with the section "Edit" alone, for the time there is no form to render it. */
    const railWith = (content: ReactNode) => <SidebarRailFrame
        storageKey={railKey}
        target={railTarget}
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
    // The sidebar is mounted tab-independently by the view, so it carries no contentId from the tab.
    // Publish the selected row's contentId into its own context layer so context-aware layout
    // elements (e.g. a Timeline in the rail) resolve the selected record — the form fields read
    // values by prop.
    return <DataContextProvider
        contextName="view-sidebar"
        initialData={{ contentId: { values: { _hid: "", contentId }, schema: {} } }}
    >
        <PageAreaTargetProvider value={targets}>
            {/* The form's page renders in the rail. What the form leaves here (its empty box) is
                hidden, else it sits beside the board and pushes it aside. No save button of the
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
                    onChange={(values) => {
                        setSaveStatus("unsaved");
                        if (changeTimeout.current) clearTimeout(changeTimeout.current);
                        changeTimeout.current = setTimeout(() => {
                            if (actionRef.current)  actionRef.current.saved()
                        }, 1200);
                    }}
                    onSubmit={async (values, dispatch) => {
                        const valuesToSend: Partial<IValues> = {
                            ...values,
                        };
                        delete valuesToSend._hid;

                        try {
                            // update content
                            setSaveStatus("saving");
                            const result = await axios.put(`${Config.backend_uri}/${contentPath}/${contentId}`, valuesToSend);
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
