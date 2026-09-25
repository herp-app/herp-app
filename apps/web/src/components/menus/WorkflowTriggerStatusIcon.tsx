import React from "react";
import { CircularProgress } from "@mui/material";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import HourglassEmptyIcon from "@mui/icons-material/HourglassEmpty";
import CloudOffIcon from "@mui/icons-material/CloudOff";
import BlockIcon from "@mui/icons-material/Block";
import type { WorkflowMenuTriggerStatus } from "./useWorkflowMenuTrigger";

/**
 * Inline run-status adornment of a workflow menu action — shared by every
 * placement (toolbar button, kanban card menu item, markdown link). Renders
 * nothing while idle; the explanatory text lives in the placement's tooltip.
 * A locked entry shows why it is locked: metadata loading, metadata
 * unavailable, workflow disabled.
 */
export default function WorkflowTriggerStatusIcon({ status }: { status: WorkflowMenuTriggerStatus }) {
    if (status === "preparing") return <CircularProgress size={14} color="inherit" sx={{ opacity: 0.5 }} />;
    if (status === "unavailable") return <CloudOffIcon fontSize="small" color="error" />;
    if (status === "disabled") return <BlockIcon fontSize="small" color="disabled" />;
    if (status === "starting" || status === "running") return <CircularProgress size={14} />;
    if (status === "suspended") return <HourglassEmptyIcon fontSize="small" color="warning" />;
    if (status === "done") return <CheckCircleOutlineIcon fontSize="small" color="success" />;
    if (status === "dropped") return <ErrorOutlineIcon fontSize="small" color="warning" />;
    if (status === "failed") return <ErrorOutlineIcon fontSize="small" color="error" />;
    return null;
}
