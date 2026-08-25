import type { TabPanelProps } from "@mui/lab";
import type { IFieldReferenceBackwardsViewFormConfiguration } from "./FieldReferenceBackwardsViewForm";
import type { IFieldReferenceBackwards } from "herp-types";
import type { FormActionRef } from "../../../../forms/FormAction";
import { TabContext, TabPanel } from "@mui/lab";
import { Tab, Tabs } from "@mui/material";
import { Box } from "@mui/system";
import { useEffect, useRef, useState } from "react";
import { useT } from "../../../../translation/Translation";
import { Modal } from "../../../../../app/modal/Modal";
import ReferenceSelectionForm from "./ReferenceSelectionForm";
import ReferenceBackwardsSelectionView from "./ReferenceBackwardsSelectionView";
import { styled } from '@mui/material/styles';

type Props = {
    title: string;
    open?: boolean;
    referenceBackwardsField: IFieldReferenceBackwards;
    handleClose: () => void
    configuration: IFieldReferenceBackwardsViewFormConfiguration;
    onSelect: (value: string) => void;
    /**
     * Open directly on this tab; the caller's per-action buttons pick it so no
     * in-modal chooser step is needed. Defaults to "select".
     */
    initialAction?: "select" | "create";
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
    const { open, handleClose, title, configuration, onSelect, referenceBackwardsField, initialAction } = props;
    const defaultTab = initialAction === "create" && configuration.createForm ? "create" : "select";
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
    // select tab, a form submit on create (its own save button is hidden).
    const apply = () => {
        if (activeTab === "select") {
            if (selected) {
                onSelect(selected);
            }
            return;
        }
        submitRef.current?.saved();
    };

    return <Modal
        open={open ? open : false}
        label={title}
        size="xl"
        onApply={apply}
        onClose={handleClose}
        applyLabel={activeTab === "create" ? t("Create") : undefined}
    >
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%" }}>
    <TabContext value={activeTab}>

        <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
            <Tabs value={activeTab} onChange={handleChange} aria-label="basic tabs example">
            {configuration.createForm && <Tab label={t("Create")} value="create" />}
            {<Tab label={t("Select from list")} value="select"  />}
            </Tabs>
        </Box>

        {configuration.createForm && <TabPanelDialog value="create">
            <ReferenceSelectionForm
                formId={configuration.createForm}
                onChange={onSelect}
                actionRef={submitRef}
            />
        </TabPanelDialog>}

        {/* {configuration.editForm && value && <TabPanelDialog value="edit">
            <ReferenceSelectionForm
                formId={configuration.editForm} 
                handleClose={handleClose} 
                onChange={onChange}
                contentId={value}
            />
        </TabPanelDialog>} */}



        <TabPanelDialog value="select">
            <ReferenceBackwardsSelectionView
                viewId={configuration.selectView}
                onSelectionChange={setSelected}
                value={undefined}
                referenceBackwardsField={referenceBackwardsField}
            />
        </TabPanelDialog>


    </TabContext>
  </Box>
  </Modal>
}