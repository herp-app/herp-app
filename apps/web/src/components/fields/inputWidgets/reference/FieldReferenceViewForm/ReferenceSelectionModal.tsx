import type { TabPanelProps } from "@mui/lab";
import type { ISelectionOptions, IValues } from "herp-types";
import type { IFieldReferenceViewFormConfiguration } from "./FieldReferenceViewForm";
import type { FormActionRef } from "../../../../forms/FormAction";
import type { FormCloseRef } from "../../../../forms/formHelper/FormWindowCloseHandler";
import { TabContext, TabPanel } from "@mui/lab";
import { Tab, Tabs, Box, Card, CardContent, CardHeader } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import T, {useT} from "../../../../translation/Translation";
import ReferenceSelectionForm from "./ReferenceSelectionForm";
import ReferenceSelectionView from "./ReferenceSelectionView";
import { styled } from '@mui/material/styles';
import { DataContextProvider } from "../../../../../app/dataContext/DataContext";
import { RecordWindow } from "../../../../../app/modal/RecordWindow";
import { FieldHighlight } from "herp-ui";
import { MultipleListContext } from "../../multiple/multipleListContext";
import { SingleColumnLayout } from "../../../../layout/singleColumnLayout";
import EditIcon from '@mui/icons-material/Edit';
import NoteAddIcon from '@mui/icons-material/NoteAdd';
import PlaylistAddCheckIcon from '@mui/icons-material/PlaylistAddCheck';

/**
 * @file Window of the view/form reference widget: set the reference by selecting from a view or by
 * creating or editing the referenced record in a form. On a page in a tab it docks as a column beside
 * the page (`RecordWindow`), so the page stays editable; elsewhere it is centred. Opened on one action
 * (a button of the field) it is titled by what it does with the record ("New Address") and shows no
 * tabs, the field's buttons switch; without one it starts on its chooser and keeps the tabs.
 */

type Props = {
    title: string;
    open?: boolean;
    handleClose: () => void
    configuration: IFieldReferenceViewFormConfiguration;
    onChange: (value: string) => void;
    value?: string;
    /**
     * Multi pick on the select tab: the view runs a multi selection (with
     * `selection`'s min/max), seeded with `initialSelection`, and Apply hands
     * the whole set to `onApply` instead of one value to `onChange`. The
     * create/edit tabs stay single-value.
     */
    multiple?: boolean;
    selection?: ISelectionOptions;
    initialSelection?: string[];
    onApply?: (hids: string[]) => void;
    /**
     * Open directly on this configured action ("selectView" | "createForm" |
     * "editForm") and skip the "how to set the reference?" chooser step.
     * Callers not passing it keep the chooser behavior.
     */
    initialAction?: "selectView" | "createForm" | "editForm";
    /** The referenced record's kind, translated ("Address"): titles the window by its action. */
    recordLabel?: string;
    /** Pre-resolved reference filter — appended to the select view's query. */
    referenceFilter?: IValues;
    /** The filter's unresolved-pill error — blocks the select list. */
    referenceFilterError?: string;
    /** Context values the filter still lacks (`key:path`) — they block the select list, too. */
    referenceFilterWaitsFor?: string[];
}

const TabPanelDialog = styled(TabPanel)<TabPanelProps>(({ theme }) => ({
    margin: 0,
    padding: 0,
    // Only the active panel is a flex item — scope the display so the `hidden`
    // attribute's `display:none` isn't overridden (otherwise every empty
    // inactive panel would share the flex height and push the active one down).
    "&:not([hidden])": {
        display: "flex",
        flexDirection: "column",
        flex: "1 1 auto",
        overflowY: "auto",
    },
}));


const ActionCard = styled(Card)(({theme}) => ({
    margin: theme.spacing(1),
    cursor: "pointer",
    "&:hover": {
        opacity: 0.8,
    }
}));

  

export default function ReferenceSelectionModal (props: Props) {
    const t = useT();
    const { open, handleClose, title, configuration, onChange, value, referenceFilter, referenceFilterError, referenceFilterWaitsFor, initialAction, multiple, selection, initialSelection, onApply, recordLabel } = props;
    const availableKeys = Object.keys(configuration).filter(key => [...value ? ["editForm"] : [], "createForm", "selectView"].includes(key)); // add editForm field only when values for editing are available
    const defaultAction = initialAction && availableKeys.includes(initialAction)
        ? initialAction
        : availableKeys.length > 1 ? "setAction" : availableKeys[0];
    const [activeTab, setActiveTab] = useState(defaultAction);

    // The select view only reports its selection; committing happens through
    // the modal's top-right Apply so the action isn't offered twice.
    const [selected, setSelected] = useState<string[]>([]);
    const submitRef = useRef<FormActionRef>(null);
    const seedSelection = multiple ? (initialSelection ?? []) : (value ? [value] : []);
    const selectionOptions: ISelectionOptions = multiple ? (selection ?? {}) : { max: 1 };
    const minSelected = multiple ? (selection?.min ?? 0) : 1;

    // Re-sync on every open so the caller's initialAction wins over a tab left
    // behind by the previous open (and over the stale initial state).
    useEffect(() => {
        if (open) {
            setActiveTab(defaultAction);
            setSelected(multiple ? (initialSelection ?? []) : (value ? [value] : []));
        }
        // Seed only on open; a changing initialSelection while open is the modal's own doing.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, defaultAction]);

    const handleTabChange = (event: React.SyntheticEvent, newValue: string) => {
        setActiveTab(newValue);
    };

    const handleValueChange = (value: string) => {
        setActiveTab(defaultAction);
        onChange(value);
    }

      const closeRef = useRef<FormCloseRef>(null);


      const close = () => {
        setActiveTab(defaultAction);
        if (closeRef.current) {
            closeRef.current.onClose(handleClose);
            return;
        }
        handleClose();
    }

    // Apply commits the active tab's action: the pending selection on the
    // select tab, a form submit on create/edit (their own save buttons are
    // hidden). On the chooser tab there is nothing to apply — hide the button.
    // Commit a selection of the select tab — from the Apply button (the pending
    // selection) or from a double-click on an entry (that selection, handed
    // over by the view so no state round-trip is needed).
    const applySelection = (hids: string[]) => {
        if (multiple && onApply) {
            if (hids.length >= minSelected) {
                setActiveTab(defaultAction);
                onApply(hids);
            }
            return;
        }
        if (hids.length === 1) {
            handleValueChange(hids[0]);
        }
    };

    const apply = () => {
        if (activeTab === "selectView") {
            applySelection(selected);
            return;
        }
        if (activeTab === "createForm" || activeTab === "editForm") {
            submitRef.current?.saved();
            return;
        }
        close();
    }

    // Opened on one action: titled by it, no tabs (the field's buttons switch).
    const onOneAction = initialAction !== undefined && activeTab !== "setAction";
    const actionTitle = !recordLabel || !onOneAction ? undefined
        : activeTab === "createForm" ? t("New $title", { $title: recordLabel })
        : activeTab === "editForm" ? t("Edit $title", { $title: recordLabel })
        : activeTab === "selectView" ? t("Choose $title", { $title: recordLabel })
        : undefined;

    return <RecordWindow
        open={open ? open : false}
        label={actionTitle ?? title}
        size="xl"
        onApply={apply}
        onClose={close}
        showApply={activeTab !== "setAction"}
        applyLabel={activeTab === "createForm" ? t("Create") : activeTab === "editForm" ? t("Update") : undefined}
    >
    {/* The ring, the list and the one-column place of the field that opened the window are not the window's. */}
    <FieldHighlight>
    <MultipleListContext.Provider value={null}>
    <SingleColumnLayout.Provider value={false}>
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%" }}>
    <TabContext value={activeTab}>
        {/**
         * Need custom DataContextProvider to store different contentId.
         */}
        <DataContextProvider contextName="referenceSelection">
            {!onOneAction && <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
                <Tabs 
                    value={activeTab} 
                    onChange={handleTabChange} 
                    aria-label="Actions to set your reference"
                >
                    {activeTab === "setAction" && <Tab 
                        value="setAction" 
                        label={"How to set the reference?"} 
                    />}
                    {configuration.editForm && activeTab !== "setAction" && value && <Tab 
                        label={t("Edit")} 
                        value="editForm" 
                        iconPosition="start"
                        icon={<EditIcon />}
                    />}
                    {configuration.selectView && activeTab !== "setAction" && <Tab 
                        label={t("Select from list")} 
                        value="selectView"  
                        iconPosition="start"
                        icon={<PlaylistAddCheckIcon />}
                    />}
                    {configuration.createForm && activeTab !== "setAction" && <Tab 
                        label={t("Create")} 
                        value="createForm"
                        iconPosition="start"
                        icon={<NoteAddIcon />}
                    />}
                </Tabs>
            </Box>}
            
            <TabPanelDialog value="createForm">
                {configuration.createForm && <ReferenceSelectionForm
                        formId={configuration.createForm}
                        onChange={handleValueChange}
                        actionRef={submitRef}
                        ref={closeRef}
                    />}
            </TabPanelDialog>

            <TabPanelDialog value="editForm">
                {configuration.editForm && value && <ReferenceSelectionForm
                    formId={configuration.editForm}
                    onChange={handleValueChange}
                    contentId={value}
                    actionRef={submitRef}
                    ref={closeRef}
                />}
            </TabPanelDialog>



            <TabPanelDialog value="selectView">
                {configuration.selectView && <ReferenceSelectionView
                    viewId={configuration.selectView}
                    onSelectionChange={setSelected}
                    onSelectionApply={applySelection}
                    selected={seedSelection}
                    selection={selectionOptions}
                    referenceFilter={referenceFilter}
                    referenceFilterError={referenceFilterError}
                    referenceFilterWaitsFor={referenceFilterWaitsFor}
                />}
            </TabPanelDialog>

            <TabPanelDialog value="setAction">
                <Box
                    sx={{
                        display: "flex",
                        p: 2,
                        justifyContent: "space-evenly",
                    }}
                >


                    {configuration.editForm && value && <ActionCard
                        onClick={() => setActiveTab("editForm")}
                    >
                        <CardHeader 
                            avatar={<EditIcon />}
                            title={<T>Edit</T>}
                            titleTypographyProps={{
                                variant: "h5",
                                component: "div",
                            }}
                        />
                        <CardContent>
                            <T>Edit and change the values of the referenced Item directly here</T>
                        </CardContent>
                    </ActionCard>}


                    {configuration.selectView && <ActionCard
                        onClick={() => setActiveTab("selectView")}
                    >
                        <CardHeader 
                            avatar={<PlaylistAddCheckIcon />}
                            title={<T>Select</T>}
                            titleTypographyProps={{
                                variant: "h5",
                                component: "div",
                            }}
                        />
                        <CardContent>
                            <T>Choose an item to reference from all existing entries</T>
                        </CardContent>
                    </ActionCard>}


                    {configuration.createForm && <ActionCard
                        onClick={() => setActiveTab("createForm")}
                    >
                        <CardHeader 
                            avatar={<NoteAddIcon />}
                            title={<T>Create</T>}
                            titleTypographyProps={{
                                variant: "h5",
                                component: "div",
                            }}
                        />
                        <CardContent>
                            <T>Create a new entry and add it as a new reference</T>
                        </CardContent>
                    </ActionCard>}


                </Box>
            </TabPanelDialog>
        </DataContextProvider>
    </TabContext>
  </Box>
  </SingleColumnLayout.Provider>
  </MultipleListContext.Provider>
  </FieldHighlight>
  </RecordWindow>
}