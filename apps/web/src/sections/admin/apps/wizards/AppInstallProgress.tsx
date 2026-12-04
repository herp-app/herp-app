import type { IAppInstallRun, IAppInstallStep } from "herp-types";
import { CircularProgress, Icon, LinearProgress, Stack, Text } from "herp-ui";
import { useEffect, useRef } from "react";
import { useSharedDocument } from "../../../../utils/useSharedDocument";
import { useT } from "../../../../components/translation/Translation";
import styles from "./AppInstallProgress.module.css";
import u from "../../../../ui/layout/utils.module.css";

/**
 * @file The live view of a run of an app: the steps with their state and time, and the log beside
 * them. The install wizard, the update wizards, the wizard that switches on features and the
 * uninstall of the lifecycle card all show it. Until the run is there it shows a spinner with a
 * placeholder. A caller that says its run is over (`running` false) gets nothing instead of the
 * spinner when no run of its own is there, because the request was refused before the run wrote
 * anything.
 */

/** The icon of a step that is not running: done, failed or still to come. */
const STEP_ICONS: Record<Exclude<IAppInstallStep["status"], "running">, string> = {
    done: "check_circle",
    failed: "error",
    pending: "radio_button_unchecked",
};

function StepIcon({ status }: { status: IAppInstallStep["status"] }) {
    if (status === "running") {
        return <CircularProgress size={18} />;
    }
    return <Icon name={STEP_ICONS[status]} size="md" className={styles.stepIcon} data-status={status} />;
}

/** Seconds a step took, once it has both ends. */
function duration(step: IAppInstallStep): string | undefined {
    if (!step.startedAt || !step.endedAt) return undefined;
    return `${((step.endedAt - step.startedAt) / 1000).toFixed(1)}s`;
}

/**
 * Live view of a run, fed by the `appInstall/<hid>` shared document.
 *
 * It only reads, the server is the only writer. The last run is kept per app. So opening this
 * after a failed run still shows which operation stopped it and how much was applied.
 */
export default function AppInstallProgress({ appId, enabled = true, since, placeholder, running = true }: {
    appId: string;
    enabled?: boolean;
    /** Only a run that started at this time or later is shown. */
    since?: number;
    /** The text below the spinner while the run is not there yet, already translated. */
    placeholder?: string;
    /**
     * Whether the caller's run is still on its way (the default). Once it is false and no run of its
     * own is there, nothing is shown: a request refused before the run never writes one.
     */
    running?: boolean;
}) {
    const t = useT();
    const { document } = useSharedDocument<IAppInstallRun>({
        namespace: `/appInstall/${appId}`,
        enabled,
    });
    const logEndRef = useRef<HTMLDivElement>(null);

    const log = document?.log;
    useEffect(() => {
        // Follow the tail: the interesting line is always the newest one, and on a failure it is the
        // last thing written before everything stops.
        logEndRef.current?.scrollIntoView({ block: "nearest" });
    }, [log?.length]);

    // The run document keeps the last run of an app, so a failed run can be read later. A wizard
    // that just started a new run must not show the old one. With `since` only a run that started
    // after this time is shown.
    const stale = since !== undefined && (document?.startedAt ?? 0) < since;

    if (!document?.steps || stale) {
        if (!running) {
            return null;
        }
        return (
            <Stack alignItems="center" spacing={2} className={u.py3}>
                <CircularProgress />
                <Text>{placeholder ?? t("Installing…")}</Text>
            </Stack>
        );
    }

    const { steps, operations } = document;
    const showProgress = operations && operations.total > 0;

    return (
        <Stack spacing={2}>
            {/* Steps and log side by side: the log is the detail of the step currently running, and
                reading one while the other scrolls out of view defeats the purpose. Stacked below
                each other only when there is no room. */}
            <div className={styles.columns}>
                <ul className={styles.steps}>
                    {steps.map((step) => {
                        const detail = step.error ?? duration(step);
                        return (
                            <li key={step.key} className={styles.step}>
                                <span className={styles.stepStatus}><StepIcon status={step.status} /></span>
                                <span className={styles.stepText}>
                                    <Text component="span" variant="body2">{t(step.label)}</Text>
                                    {detail && <Text component="span" variant="caption" color={step.error ? "error" : "muted"}>{detail}</Text>}
                                </span>
                            </li>
                        );
                    })}
                </ul>

                {log && log.length > 0 && (
                    <div className={styles.log}>
                        {log.map((entry, index) => (
                            <Text
                                key={index}
                                variant="caption"
                                component="div"
                                color={entry.level === "error" ? "error" : "muted"}
                                className={styles.logLine}
                            >
                                {entry.message}
                            </Text>
                        ))}
                        <div ref={logEndRef} />
                    </div>
                )}
            </div>

            {showProgress && (
                <Stack spacing={0.5}>
                    <Stack direction="row" justifyContent="space-between">
                        <Text variant="caption" color="muted">{t("Applied configuration")}</Text>
                        <Text variant="caption" color="muted">
                            {operations.done + operations.failed} / {operations.total}
                        </Text>
                    </Stack>
                    <LinearProgress
                        variant="determinate"
                        color={operations.failed > 0 ? "error" : "primary"}
                        value={Math.min(100, ((operations.done + operations.failed) / operations.total) * 100)}
                    />
                </Stack>
            )}
        </Stack>
    );
}
