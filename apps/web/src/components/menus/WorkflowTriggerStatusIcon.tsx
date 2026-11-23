import React from "react";
import { CircularProgress, Icon } from "herp-ui";
import type { WorkflowMenuTriggerStatus } from "./useWorkflowMenuTrigger";
import styles from "./WorkflowTriggerStatusIcon.module.css";

/**
 * @file Inline run-status adornment of a workflow menu action — shared by every placement (toolbar
 * button, kanban card menu item, markdown link), herp-ui Icon and CircularProgress coloured by
 * severity tokens. Renders nothing while idle; the explanatory text lives in the placement's tooltip,
 * so the adornment is decorative. A locked entry shows why it is locked: metadata loading, metadata
 * unavailable, workflow disabled.
 */

const ICONS: Partial<Record<WorkflowMenuTriggerStatus, { name: string; tone: "error" | "warning" | "success" | "disabled" }>> = {
    unavailable: { name: "cloud_off", tone: "error" },
    disabled: { name: "block", tone: "disabled" },
    suspended: { name: "hourglass_empty", tone: "warning" },
    done: { name: "check_circle_outline", tone: "success" },
    dropped: { name: "error_outline", tone: "warning" },
    failed: { name: "error_outline", tone: "error" },
};

export default function WorkflowTriggerStatusIcon({ status }: { status: WorkflowMenuTriggerStatus }) {
    if (status === "preparing") return <CircularProgress size={16} color="inherit" className={styles.preparing} aria-hidden />;
    if (status === "starting" || status === "running") return <CircularProgress size={16} aria-hidden />;
    const icon = ICONS[status];
    if (!icon) return null;
    return <Icon name={icon.name} size="md" className={styles.icon} data-tone={icon.tone} />;
}
