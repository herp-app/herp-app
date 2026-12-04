import type { TabPanelProps } from "@mui/lab";
import type { IFieldReferenceBackwardsViewFormConfiguration } from "./FieldReferenceBackwardsViewForm";
import type { IFieldReferenceBackwards, IValues } from "herp-types";
import type { FormActionRef } from "../../../../forms/FormAction";
import { TabContext, TabPanel } from "@mui/lab";
import { Tab, Tabs } from "@mui/material";
import { Box } from "@mui/system";
import { useEffect, useRef, useState } from "react";
import { useT } from "../../../../translation/Translation";
import { RecordWindow } from "../../../../../app/modal/RecordWindow";
import { DataContextProvider } from "../../../../../app/dataContext/DataContext";
import ReferenceSelectionForm from "./ReferenceSelectionForm";
import ReferenceBackwardsSelectionView from "./ReferenceBackwardsSelectionView";
import { styled } from '@mui/material/styles';

/**
 * @file The modal of the backwards-reference list: tabs to select an existing record (applied with
 * the modal's Apply), create a new one or edit the chosen one, each offered only when its view or
 * form is configured; it opens on the tab the caller asks for. On a page in a tab it docks as a column
 * beside the page (`RecordWindow`, designer 2026-12-04); elsewhere it is centred.
 */

type Props = {
    title: string;
    open?: boolean;
    referenceBackwardsField: IFieldReferenceBackwards;
    handleClose: () => void
    configuration: IFieldReferenceBackwardsViewFormConfiguration;
    onSelect: (value: string) => void;
    /** Called after the edit form saved — the record is already linked, so the
     *  caller must NOT re-add the reference (unlike onSelect). */
    onEdited?: (value: string) => void;
    /** The record the edit tab loads; without it the edit tab is not offered. */
    editContentId?: string;
    /** Initial values for the create form — the caller seeds the forward
     *  reference (host record) plus its resolved `createDefaults`. */
    seedValues?: IValues;
    /**
     * Open directly on this tab; the caller's per-action buttons pick it so no
     * in-modal chooser step is needed. Defaults to "select".
     */
    initialAction?: "select" | "create" | "edit";
}

const TabPanelDialog = styled(TabPanel)<TabPanelProps>(({ theme }) => ({
    margin: 0,
    padding: 0,
    // Only the active panel is a flex item — see ReferenceSelectionModal.
    "&:not([hidden])": {
        display: "flex",
        flexDirection: "column",
        flex: "1 1 auto",
        overflowY: "auto",
    },
}));

export default function ReferenceBackwardsSelectionModal (props: Props) {
    const t = useT();
    const { open, handleClose, title, configuration, onSelect, onEdited, editContentId, seedValues, referenceBackwardsField, initialAction } = props;
    // Contract from the widget's configurationSchema: no selectView configured
    // means selecting existing entries is not possible (no auto-view fallback).
    const selectEnabled = Boolean(configuration.selectView);
    const defaultTab = initialAction === "create" && configuration.createForm ? "create"
        : initialAction === "edit" && configuration.editForm && editContentId ? "edit"
        : selectEnabled ? "select"
        : configuration.createForm ? "create"
        : "select";
    const [activeTab, setActiveTab] = useState(defaultTab);
    // The select view only reports its selection; committing happens through
    // the modal's top-right Apply so the action isn't offered twice.
    const [selected, setSelected] = useState<string | undefined>(undefined);
    const submitRef = useRef<FormActionRef>(null);

    // Re-sync on every open so the caller's initialAction wins over a tab left
    // behind by the previous open.
    useEffect(() => {
        if (open) {
            setActiveTab(defaultTab);
            setSelected(undefined);
        }
    }, [open, defaultTab]);

    const handleChange = (event: React.SyntheticEvent, newValue: string) => {
        setActiveTab(newValue);
      };

    // Apply commits the active tab's action: the pending selection on the
    // select tab, a form submit on create/edit (their own save buttons are
    // hidden).
    const apply = () => {
        if (activeTab === "select") {
            if (selected) {
                onSelect(selected);
            }
            return;
        }
        submitRef.current?.saved();
    };

    return <RecordWindow
        open={open ? open : false}
        label={title}
        size="xl"
        onApply={apply}
        onClose={handleClose}
        applyLabel={activeTab === "create" ? t("Create") : activeTab === "edit" ? t("Save") : undefined}
    >
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%" }}>
    <TabContext value={activeTab}>
        {/**
         * Own data-context scope (mirrors ReferenceSelectionModal): the
         * modal-hosted form publishes its `formValues` into THIS instance
         * instead of clobbering — and on unmount clearing — the hosting
         * form's context.
         */}
        <DataContextProvider contextName="referenceBackwardsSelection">

            <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
                <Tabs value={activeTab} onChange={handleChange} aria-label="basic tabs example">
                {configuration.createForm && <Tab label={t("Create")} value="create" />}
                {configuration.editForm && editContentId && <Tab label={t("Edit")} value="edit" />}
                {selectEnabled && <Tab label={t("Select from list")} value="select"  />}
                </Tabs>
            </Box>

            {configuration.createForm && <TabPanelDialog value="create">
                <ReferenceSelectionForm
                    formId={configuration.createForm}
                    onChange={onSelect}
                    actionRef={submitRef}
                    seedValues={seedValues}
                />
            </TabPanelDialog>}

            {configuration.editForm && editContentId && <TabPanelDialog value="edit">
                <ReferenceSelectionForm
                    formId={configuration.editForm}
                    onChange={onEdited ? onEdited : onSelect}
                    contentId={editContentId}
                    actionRef={submitRef}
                />
            </TabPanelDialog>}

            {selectEnabled && <TabPanelDialog value="select">
                <ReferenceBackwardsSelectionView
                    viewId={configuration.selectView}
                    onSelectionChange={setSelected}
                    // Double-click on an entry: select and apply in one go.
                    onSelectionApply={(id) => onSelect(id)}
                    value={undefined}
                    referenceBackwardsField={referenceBackwardsField}
                />
            </TabPanelDialog>}

        </DataContextProvider>
    </TabContext>
  </Box>
  </RecordWindow>
}