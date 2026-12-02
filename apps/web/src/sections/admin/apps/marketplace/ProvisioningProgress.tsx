import { CircularProgress, Icon, Stack, Text } from "herp-ui";
import { useT } from "../../../../components/translation/Translation";
import type { Provisioning, ProvisionStep, ProvisionStepStatus } from "./useManagedProvisioning";
import styles from "./ProvisioningProgress.module.css";

/**
 * @file The progress of adding a managed app: the steps on the left (grey pending, a spinner while
 * running, green done, red failed) and the log of the run on the right.
 */

const DEFAULT_STEPS: Array<ProvisionStep> = [
    { key: "pull", label: "Pull image", status: "pending" },
    { key: "read", label: "Read the package", status: "pending" },
    { key: "record", label: "Add the app", status: "pending" },
];

function StepIcon({ status }: { status: ProvisionStepStatus }) {
    if (status === "running") {
        return <CircularProgress size={16} color="warning" />;
    }
    if (status === "done") {
        return <Icon name="check_circle" size="md" className={styles.done} />;
    }
    if (status === "error") {
        return <Icon name="error" size="md" className={styles.failed} />;
    }
    return <Icon name="radio_button_unchecked" size="md" className={styles.pending} />;
}

export default function ProvisioningProgress({ provisioning }: { provisioning?: Provisioning }) {
    const t = useT();
    const steps = provisioning?.steps.length ? provisioning.steps : DEFAULT_STEPS;
    return (
        <div className={styles.root}>
            <Stack spacing={1.5} className={styles.steps}>
                {steps.map((step) => (
                    <div key={step.key} className={styles.step}>
                        <span className={styles.stepIcon}><StepIcon status={step.status} /></span>
                        <Text variant="body2" color={step.status === "pending" ? "muted" : "text"}>{t(step.label)}</Text>
                    </div>
                ))}
            </Stack>
            <div className={styles.logBox}>
                <Text variant="caption" color="muted">{t("Logs")}</Text>
                <div className={styles.log}>
                    {provisioning?.logs.length
                        ? provisioning.logs.map((line, index) => <div key={index} className={styles.line}>{line}</div>)
                        : <div className={styles.line}>{t("Starting…")}</div>}
                </div>
            </div>
        </div>
    );
}
