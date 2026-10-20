import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { workflowTaskKind } from "herp-types";
import { Badge, Box, IconButton, List, ListItemButton, ListItemIcon, ListItemText, Popover, Typography } from "@mui/material";
import AssignmentIndIcon from "@mui/icons-material/AssignmentInd";
import EditNoteIcon from "@mui/icons-material/EditNote";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import T from "../translation/Translation";
import { activeWorkflowTaskAtom, workflowTasksAtom } from "./TaskInboxContext";
import TaskFormDialog from "./TaskFormDialog";
import TaskInboxSync from "./TaskInboxSync";

/**
 * @file Top-bar workflow task inbox: open-task badge, the task list (with a kind icon per row)
 * and the task dialog.
 */

/**
 * Top-bar workflow task inbox: badge with the open-task count, a popover
 * list of the caller's tasks and the fill-in dialog. Sits next to the
 * notification bell; the list itself stays open-tasks-only — completed
 * tasks simply disappear (for the whole assignee role).
 */
export default function TaskInboxButton() {
    const tasks = useAtomValue(workflowTasksAtom);
    const setActive = useSetAtom(activeWorkflowTaskAtom);
    const [anchorEl, setAnchorEl] = React.useState<HTMLButtonElement | null>(null);

    const open = Boolean(anchorEl);

    return <>
        {/* Pulls the task inbox over the /events stream into the atoms. */}
        <TaskInboxSync />
        <IconButton color="inherit" onClick={(event) => setAnchorEl(event.currentTarget)} size="large">
            <Badge badgeContent={tasks.length} color="secondary">
                <AssignmentIndIcon />
            </Badge>
        </IconButton>

        <Popover
            id={open ? "workflow-task-inbox" : undefined}
            open={open}
            anchorEl={anchorEl}
            onClose={() => setAnchorEl(null)}
            anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
            transformOrigin={{ vertical: "top", horizontal: "right" }}
        >
            <Box sx={{ width: 360, maxHeight: 420, overflow: "auto" }}>
                {tasks.length === 0 && (
                    <Typography color="text.secondary" sx={{ p: 2 }}>
                        <T>No open tasks</T>
                    </Typography>
                )}
                <List dense disablePadding>
                    {tasks.map((task) => (
                        <ListItemButton
                            key={String(task._hid)}
                            onClick={() => {
                                setActive(task);
                                setAnchorEl(null);
                            }}
                        >
                            <ListItemIcon sx={{ minWidth: 36 }}>
                                {workflowTaskKind(task.kind) === "display"
                                    ? <InfoOutlinedIcon fontSize="small" aria-label="Information" />
                                    : <EditNoteIcon fontSize="small" aria-label="Form" />}
                            </ListItemIcon>
                            <ListItemText
                                primary={task.title}
                                primaryTypographyProps={{ noWrap: true }}
                                secondaryTypographyProps={{ component: "div" }}
                                secondary={<>
                                    {task.description && (
                                        <Typography variant="body2" color="text.secondary" noWrap component="div">
                                            {task.description}
                                        </Typography>
                                    )}
                                    {task.due && (
                                        <Typography variant="caption" color="text.secondary" component="div">
                                            <T>Due</T>: {new Date(task.due).toLocaleString()}
                                        </Typography>
                                    )}
                                </>}
                            />
                        </ListItemButton>
                    ))}
                </List>
            </Box>
        </Popover>

        <TaskFormDialog />
    </>;
}
