import type { IApp, IAppTask, IAppTaskResponse } from "herp-types";
import { CircularProgress, LinearProgress } from "herp-ui";
import { useState } from "react";
import Axios from "axios";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
    Box,
    Button,
    Collapse,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    ListItem,
    Typography,
} from "@mui/material";
import { LoadingButton } from "@mui/lab";
import { ChevronRight } from "@mui/icons-material";
import Config from "../../../../Config";
import T from "../../../../components/translation/Translation";
import { Modal } from "../../../../app/modal/Modal";
import { getHid } from "../../../../utils/helper";
import CodeView from "../shared/AppCodeView";
import { messageOf } from "../shared/appErrors";
import { APP_TASK_POLL_INTERVAL } from "../shared/appQueries";

/**
 * @file One row of the tasks card: the title of a task, a button that shows its last result and a
 * button that runs it. A task with a confirm text asks before it starts. While the task runs,
 * the row shows its progress and asks the server for its state every few seconds.
 */

/** The state of a task as the app answers it. The output can be any JSON. */
type TaskStatus = IAppTaskResponse<unknown>;

/** Whether the task still runs. Without any state it does not. */
const isRunning = (status: TaskStatus | undefined): boolean => Boolean(status) && status?.done !== true;

export default function AppManageTask({ task, app }: { task: IAppTask; app: IApp }) {
    const queryClient = useQueryClient();
    const taskPath = `/apps/${getHid(app._hid)}/task/${task.name}`;

    const [resultOpen, setResultOpen] = useState(false);
    const [outputOpen, setOutputOpen] = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);
    /** True while the POST that starts the task is on its way. */
    const [starting, setStarting] = useState(false);
    /** Why the last start failed. It is shown as the output until the next start. */
    const [startError, setStartError] = useState<string>();

    // The state is read once when the page opens, so a task that still runs from before is
    // seen. After that it is only asked again while the task runs.
    const { data: serverStatus, refetch } = useQuery<TaskStatus>(
        [taskPath],
        {
            refetchInterval: (data) => (isRunning(data) ? APP_TASK_POLL_INTERVAL : false),
            retry: false,
            refetchOnWindowFocus: false,
        },
    );
    const status: TaskStatus | undefined = startError !== undefined ? { data: startError, done: true } : serverStatus;
    const running = isRunning(status);

    const runTask = async () => {
        setStarting(true);
        try {
            const response = await Axios.post<TaskStatus>(`${Config.backend_uri}${taskPath}`);
            setStartError(undefined);
            // The answer of the start is the newest state of the task. A read that is still on
            // its way is older, so it is cancelled and cannot overwrite the answer.
            await queryClient.cancelQueries([taskPath]);
            queryClient.setQueryData<TaskStatus>([taskPath], response.data);
            if (!response.data.done) {
                refetch();
            }
        } catch (e) {
            setStartError(messageOf(e, "The task could not be started"));
        } finally {
            setStarting(false);
        }
        setConfirmOpen(false);
        setResultOpen(true);
    };

    /** Asks first when the task has a confirm text, else starts right away. */
    const askOrRunTask = () => {
        if (task.confirmDialogTitle || task.confirmDialogText) {
            setConfirmOpen(true);
            return;
        }
        setResultOpen(true);
        runTask();
    };

    return (
        <ListItem sx={{ display: "flex", justifyContent: "space-between", py: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
                <T>{task.title}</T>
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center" }}>
                <Button onClick={() => setResultOpen(true)}>Show</Button>
                {!running && <Button onClick={askOrRunTask}>Run</Button>}
                {running && (
                    <Box sx={{ position: "relative", display: "inline-flex" }}>
                        <CircularProgress variant="determinate" value={status?.percentage ?? undefined} />
                        {status?.percentage && (
                            <Box
                                sx={{
                                    top: 0,
                                    left: 0,
                                    bottom: 0,
                                    right: 0,
                                    position: "absolute",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                }}
                            >
                                <Typography variant="caption" component="div" color="text.secondary">
                                    {`${Math.round(status.percentage)}%`}
                                </Typography>
                            </Box>
                        )}
                    </Box>
                )}
            </Box>

            <Modal
                open={resultOpen}
                label={`Task ${task.title}`}
                size="lg"
                onClose={() => setResultOpen(false)}
                showApply={false}
            >
                <Box sx={{ p: 2 }}>
                    {running && (
                        <Box paddingBottom={2}>
                            <Typography paddingBottom={2}>Task is running...</Typography>
                            <LinearProgress variant="determinate" value={status?.percentage ?? undefined} />
                        </Box>
                    )}

                    {!running && (
                        <Box paddingBottom={2}>
                            <Button variant="contained" onClick={askOrRunTask} fullWidth>Run task</Button>
                        </Box>
                    )}

                    {Boolean(status?.data) && (
                        <Box paddingTop={1} id="alert-dialog-description">
                            <Box
                                onClick={() => setOutputOpen((value) => !value)}
                                sx={{ display: "flex", alignItems: "center", gap: 1, cursor: "pointer" }}
                            >
                                <ChevronRight sx={{ transform: outputOpen ? "rotate(90deg)" : "rotate(0deg)", transition: "transform 0.3s ease-in-out" }} />
                                <Typography>Task output</Typography>
                            </Box>

                            <Collapse in={outputOpen}>
                                <CodeView>
                                    {JSON.stringify(status?.data, null, 4)}
                                </CodeView>
                            </Collapse>
                        </Box>
                    )}
                </Box>
            </Modal>

            <Dialog
                open={confirmOpen}
                onClose={() => setConfirmOpen(false)}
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
                    <Button onClick={() => setConfirmOpen(false)} autoFocus>
                        Cancel
                    </Button>
                    <LoadingButton loading={starting} onClick={runTask}>
                        {task.confirmDialogButtonText ?? "Start"}
                    </LoadingButton>
                </DialogActions>
            </Dialog>
        </ListItem>
    );
}
