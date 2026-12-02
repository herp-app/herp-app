import { useCallback, useEffect, useState } from "react";
import Axios from "axios";
import Config from "../../../../Config";
import { messageOf } from "../shared/appErrors";

/**
 * @file Adding an app herp runs itself (a managed app): `start` asks the core to pull the image,
 * read the package and write the app record, then the hook polls that provisioning until it has
 * registered or failed. `discard` removes the record of a failed add. The add dialog and the
 * marketplace both use it.
 */

export type ProvisionStepStatus = "pending" | "running" | "done" | "error";
export type ProvisionStep = { key: string; label: string; status: ProvisionStepStatus };
export type Provisioning = {
    id: string;
    alias: string;
    steps: Array<ProvisionStep>;
    logs: Array<string>;
    overall: "running" | "registered" | "failed";
    appId?: string;
};

const POLL_INTERVAL_MS = 2000;
/** After this many failed polls in a row the hook gives up. */
const MAX_POLL_FAILURES = 5;

export interface IManagedProvisioning {
    /** Set while a provisioning runs or ended, until `reset`. */
    provisioningId?: string;
    /** The last state the core reported. */
    provisioning?: Provisioning;
    /** `running` until the core reports the end; undefined while nothing was started. */
    overall?: Provisioning["overall"];
    /** The text of a failed start, poll or discard. */
    error?: string;
    /** True while `discard` runs. */
    removing: boolean;
    /** Starts adding the app of `image`; false when the core refused. */
    start: (image: string) => Promise<boolean>;
    /** Removes the app of a failed add again. */
    discard: () => Promise<void>;
    /** Forgets the provisioning, e.g. when the dialog closes. */
    reset: () => void;
}

export function useManagedProvisioning(): IManagedProvisioning {
    const [provisioningId, setProvisioningId] = useState<string>();
    const [provisioning, setProvisioning] = useState<Provisioning>();
    const [error, setError] = useState<string>();
    const [removing, setRemoving] = useState(false);

    const reset = useCallback(() => {
        setProvisioningId(undefined);
        setProvisioning(undefined);
        setError(undefined);
        setRemoving(false);
    }, []);

    const start = useCallback(async (image: string) => {
        setError(undefined);
        setProvisioning(undefined);
        try {
            const { data } = await Axios.post<{ provisioningId: string; alias: string }>(`${Config.backend_uri}/apps/managed`, { image });
            setProvisioningId(data.provisioningId);
            return true;
        } catch (e) {
            setError(messageOf(e, "Could not start provisioning"));
            return false;
        }
    }, []);

    // Poll the provisioning until it leaves the running state.
    useEffect(() => {
        if (!provisioningId) {
            return;
        }
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout>;
        // The server keeps a provisioning in memory and loses it with a restart. After some
        // failed polls in a row the hook gives up.
        let failures = 0;

        const poll = async () => {
            try {
                const { data } = await Axios.get<Provisioning>(`${Config.backend_uri}/apps/managed/${provisioningId}/status`);
                if (cancelled) {
                    return;
                }
                failures = 0;
                setProvisioning(data);
                if (data.overall !== "running") {
                    return; // The provisioning ended, so the polling stops.
                }
            } catch {
                if (cancelled) {
                    return;
                }
                failures += 1;
                if (failures >= MAX_POLL_FAILURES) {
                    setProvisioningId(undefined);
                    setProvisioning(undefined);
                    setError("The provisioning is no longer known — most likely the server restarted. Start the add again.");
                    return;
                }
            }
            timer = setTimeout(poll, POLL_INTERVAL_MS);
        };

        poll();
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [provisioningId]);

    const discard = useCallback(async () => {
        if (!provisioningId) {
            return;
        }
        setRemoving(true);
        try {
            await Axios.delete(`${Config.backend_uri}/apps/managed/${provisioningId}`);
            reset();
        } catch (e) {
            setError(messageOf(e, "Could not remove the app"));
            setRemoving(false);
        }
    }, [provisioningId, reset]);

    return {
        provisioningId,
        provisioning,
        overall: provisioningId ? provisioning?.overall ?? "running" : undefined,
        error,
        removing,
        start,
        discard,
        reset,
    };
}
