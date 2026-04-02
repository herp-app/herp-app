import type { TabPanelProps } from "@mui/lab";
import type { PaperProps } from "@mui/material";
import type { IFieldReferenceViewFormConfiguration } from "./FieldReferenceViewForm";
import type { FormCloseRef } from "../../../../forms/formHelper/FormWindowCloseHandler";
import { TabContext, TabPanel } from "@mui/lab";
import { Dialog, DialogTitle, Paper, Tab, Tabs, Box, Card, CardContent, CardHeader } from "@mui/material";
import { useMemo, useRef, useState } from "react";
import T, {useT} from "../../../../translation/Translation";
import ReferenceSelectionForm from "./ReferenceSelectionForm";
import ReferenceSelectionView from "./ReferenceSelectionView";
import { styled } from '@mui/material/styles';
import { DataContextProvider } from "../../../../../app/dataContext/DataContext";
import Draggable from 'react-draggable';
import { camelCase } from "lodash";
import EditIcon from '@mui/icons-material/Edit';
import NoteAddIcon from '@mui/icons-material/NoteAdd';
import PlaylistAddCheckIcon from '@mui/icons-material/PlaylistAddCheck';
import DragBox from "../../../../../ui/components/DragBox";

type Props = {
    title: string;
    open?: boolean;
    handleClose: () => void
    configuration: IFieldReferenceViewFormConfiguration;
    onChange: (value: string) => void;
    value?: string;
}

const TabPanelDialog = styled(TabPanel)<TabPanelProps>(({ theme }) => ({
    display: "flex", 
    flexDirection: "column", 
    margin: 0,
    padding: 0, 
    flex: "1 1 auto",
    overflowY: "auto",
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
    const { open, handleClose, title, configuration, onChange, value } = props;
    const availableKeys = Object.keys(configuration).filter(key => [...value ? ["editForm"] : [], "createForm", "selectView"].includes(key)); // add editForm field only when values for editing are available
    const defaultAction = availableKeys.length > 1 ? "setAction" : availableKeys[0];
    const [activeTab, setActiveTab] = useState(defaultAction);
    const dragHandleId = camelCase(title)

    const handleTabChange = (event: React.SyntheticEvent, newValue: string) => {
        setActiveTab(newValue);
    };

    const handleValueChange = (value: string) => {
        setActiveTab(defaultAction);
        onChange(value);
    }

    const PaperComponent = useMemo(() => (props: PaperProps) => {
      return (
          <Draggable
            handle={"#" + dragHandleId}
            cancel={'[class*="MuiDialogContent-root"]'}
          >
            <Paper {...props} />
          </Draggable>
        );
      }, [dragHandleId]);

      
      const closeRef = useRef<FormCloseRef>(null);


      const close = () => {
        setActiveTab(defaultAction);
        if (closeRef.current) {
            closeRef.current.onClose(handleClose);
            return;
        } 
        handleClose();
    }

    return <Dialog 
        open={open ? open : false} 
        onClose={close}
        fullWidth={true}
        maxWidth={"xl"}
        scroll="paper"
        PaperComponent={PaperComponent}
        aria-labelledby={dragHandleId}
    >
    <Box
        sx={{
            width: "100%",
            pt: 1,
            display: "flex",
            justifyContent: "center",
            cursor: 'move',
        }}
        id={dragHandleId}
    >
        <DragBox />
    </Box>
    <DialogTitle>{title}</DialogTitle>
    <TabContext value={activeTab}>
        {/**
         * Need custom DataContextProvider to store different contentId.
         */}
        <DataContextProvider contextName="referenceSelection">
            <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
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
            </Box>
            
            <TabPanelDialog value="createForm">
                {configuration.createForm && <ReferenceSelectionForm
                        formId={configuration.createForm} 
                        handleClose={close} 
                        onChange={handleValueChange}
                        ref={closeRef}
                    />}
            </TabPanelDialog>

            <TabPanelDialog value="editForm">
                {configuration.editForm && value && <ReferenceSelectionForm
                    formId={configuration.editForm} 
                    handleClose={close} 
                    onChange={handleValueChange}
                    contentId={value}
                    ref={closeRef}
                />}
            </TabPanelDialog>



            <TabPanelDialog value="selectView">
                {configuration.selectView && <ReferenceSelectionView 
                    viewId={configuration.selectView} 
                    handleClose={close} 
                    onChange={handleValueChange}
                    value={value}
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

  </Dialog>
}