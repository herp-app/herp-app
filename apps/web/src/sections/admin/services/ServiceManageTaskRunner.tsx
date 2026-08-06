import type { IMicroservice, IMicroserviceTaskResponse, IServiceTask } from "herp-types";
import { Box, Button, Card, CardContent, CardHeader, CircularProgress, Collapse, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Divider, LinearProgress, List, ListItem, Typography } from "@mui/material";
import T from "../../../components/translation/Translation";
import { Modal } from "../../../app/modal/Modal";
import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LoadingButton } from "@mui/lab";
import CodeView from "./ServiceCodeView";
import axios from "axios";
import Config from "../../../Config";
import { ChevronRight } from "@mui/icons-material";


const ServiceManageTaskRunner = (props: {service: IMicroservice}) => {
    const { service } = props;


    const tasks = useMemo<IServiceTask[]>(() => {
        if (service.endpoints){
            return service.endpoints.filter(e => !!e.task).map(t => (t.task)) as IServiceTask[];
        }
        return [];
    }, [service.endpoints]);

    
    return <Card>
                        <CardHeader
                            title={<T>Tasks</T>}
                            titleTypographyProps={{
                                variant: "h4",
                                component: "h2",
                            }}
                        />
                        <CardContent>
                            {tasks.length === 0 && <>No tasks available</>}
                            {tasks.length > 0 && <List>
                                {tasks.map((item) => (<React.Fragment key={item.name}>
                                    <Task task={item} service={service} />
                                    <Divider />
                                </React.Fragment>))}

                            </List>}
                        </CardContent>
                    </Card>
}

export default ServiceManageTaskRunner;


const Task = (props: {task: IServiceTask, service: IMicroservice}) => {
    const { task, service } = props;

    const [showDetails, setShowDetails] = useState(false);
    const [taskStarted, setTaskStarted] = useState(false);
    const [updateInterval, setUpdateInterval] = useState<number | false>(false);
    const [status, setStatus] = useState<IMicroserviceTaskResponse<any>>();
    // Poll the task status once when the page opens (to pick up a task
    // still running from an earlier session), then only keep polling
    // while it reports running via `updateInterval`. No refetch on window
    // focus — opening the page shouldn't re-hammer every task's status.
    const {data: taskStatus, refetch} = useQuery<IMicroserviceTaskResponse<any>>(
        [`/services/${service._hid.toString()}/task/${task.name}`],
        { refetchInterval: updateInterval, retry: false, refetchOnWindowFocus: false },
    );

    const running = status && status?.done !== true;

    useEffect(() => {
        if (!running) {
            setUpdateInterval(false);
            setTaskStarted(false);
        }
        if (running) {
            setUpdateInterval(3000);
        }
    }, [running]);

    useEffect(() => {
        setStatus(taskStatus);
    }, [taskStatus]);

    const [open, setOpen] = useState(false);


    const handleClose = () => {
        setOpen(false);
    }

    const handleOpen = () => {
        setOpen(true);
    }


    const [openTaskConfirmation, setOpenTaskConfirmation] = useState(false);

    const handleCloseTaskConfirmation = () => {
        setOpenTaskConfirmation(false);
    }

    const handleOpenTaskConfirmation = () => {
        setOpenTaskConfirmation(true);
    }

    const preRunTask = () => {
        if (task.confirmDialogTitle || task.confirmDialogText) {
            handleOpenTaskConfirmation();
            return;
        }
        handleOpen();
        runTask();
    }

    const runTask = async () => {
        setTaskStarted(true);

        // A failed start must land somewhere the user can read it — without the catch, the dialog
        // kept its spinner forever while the rejection went to the console.
        try {
            const response = await axios.post(`${Config.backend_uri}/services/${service._hid.toString()}/task/${task.name}`);
            setStatus(response.data);

            if (response.data.done) {
                setTaskStarted(false);
            }

            if (!response.data.done) {
                setUpdateInterval(3000);
                refetch();
            }
        } catch (e) {
            setTaskStarted(false);
            const message = axios.isAxiosError(e)
                ? (e.response?.data as { message?: string })?.message ?? e.message
                : e instanceof Error ? e.message : "The task could not be started";
            setStatus({ data: message, done: true });
        }

        handleCloseTaskConfirmation();
        handleOpen();
    }


    return <ListItem
        sx={{ display: "flex", justifyContent: "space-between", py: 0.5 }}
    >
        <Typography variant="body2" color="text.secondary">
            <T>{task.title}</T>
        </Typography>
        <Box sx={{display: "flex", alignItems: "center"}}>
            <Button onClick={handleOpen}>Show</Button>
            {!running && <Button onClick={preRunTask}>Run</Button>}
            {running && <Box sx={{ position: 'relative', display: 'inline-flex' }}>
                <CircularProgress variant="determinate" value={status?.percentage ?? undefined} />
                {status?.percentage && <Box
                    sx={{
                    top: 0,
                    left: 0,
                    bottom: 0,
                    right: 0,
                    position: 'absolute',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    }}
                >
                    <Typography
                    variant="caption"
                    component="div"
                    color="text.secondary"
                    >{`${Math.round(status.percentage)}%`}</Typography>
                </Box>}
            </Box>}
        </Box>

        <Modal
            open={open}
            label={`Task ${task.title}`}
            size="lg"
            onClose={handleClose}
            showApply={false}
        >
            <Box sx={{ p: 2 }}>
                {running && <Box paddingBottom={2}>
                    <Typography paddingBottom={2}>Task is running...</Typography>
                    <LinearProgress variant="determinate" value={status?.percentage ?? undefined} />
                </Box>}

                {!running && <Box paddingBottom={2}><Button variant="contained" onClick={preRunTask} fullWidth >Run task</Button></Box>}

                {status?.data && <Box paddingTop={1} id="alert-dialog-description">
                    <Box onClick={() => {setShowDetails(d => !d)}} sx={{ display: 'flex', alignItems: 'center', gap: 1, cursor: 'pointer'}}>
                        <ChevronRight sx={{transform: showDetails ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform 0.3s ease-in-out' }} />
                        <Typography >Task output</Typography>
                    </Box>

                    <Collapse in={showDetails}>
                        <CodeView>
                            {JSON.stringify(status?.data, null, 4)}
                        </CodeView>
                    </Collapse>
                </Box>}
            </Box>
        </Modal>


        <Dialog
            open={openTaskConfirmation}
            onClose={handleCloseTaskConfirmation}
            aria-labelledby="task-run-confirm-title"
            aria-describedby="task-run-confirm-description"
            maxWidth="lg"
        >
            <DialogTitle id="task-run-confirm-title">
                {task.confirmDialogTitle ?? "Start task?"}
            </DialogTitle>
            <DialogContent dividers>
                <DialogContentText>
                    {task.confirmDialogText ?? "You are sure to start the task?"}
                </DialogContentText>
            </DialogContent>
            <DialogActions>
                <Button onClick={handleCloseTaskConfirmation} autoFocus>
                    Cancel
                </Button>
                <LoadingButton loading={taskStarted} onClick={runTask}>
                    {task.confirmDialogButtonText ?? "Start"}
                </LoadingButton>
            </DialogActions>
        </Dialog>
    </ListItem>

}