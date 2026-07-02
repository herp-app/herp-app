import type { TabPanelProps } from "@mui/lab";
import type { IFieldReferenceBackwardsViewFormConfiguration } from "./FieldReferenceBackwardsViewForm";
import type { IFieldReferenceBackwards } from "herp-types";
import { TabContext, TabPanel } from "@mui/lab";
import { Tab, Tabs } from "@mui/material";
import { Box } from "@mui/system";
import { useState } from "react";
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
    const { open, handleClose, title, configuration, onSelect, referenceBackwardsField } = props;
    const [activeTab, setActiveTab] = useState("select");

    const handleChange = (event: React.SyntheticEvent, newValue: string) => {
        setActiveTab(newValue);
      };

    return <Modal
        open={open ? open : false}
        label={title}
        size="xl"
        onApply={handleClose}
        onClose={handleClose}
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
                handleClose={handleClose} 
                onChange={onSelect}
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
                handleClose={handleClose} 
                onChange={onSelect}
                value={undefined}
                referenceBackwardsField={referenceBackwardsField}
            />
        </TabPanelDialog>


    </TabContext>
  </Box>
  </Modal>
}