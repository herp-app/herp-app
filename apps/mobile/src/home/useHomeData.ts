import type { IListResponse, IMobileTrigger, IWorkflowTaskWire } from "herp-types";
import { useCallback, useEffect, useRef, useState } from "react";
import { HttpError, SessionEndedError, isTransientError, type IMobileUserInfo, type ISessionClient } from "../session/sessionClient";
import { parseTenantList, tenantLookupAfterFailure, type TenantLookup } from "./homeModel";

/**
 * @file Data of the home screen (plan §4 "Home"): the own user, the mobile-trigger cards, Open tasks and
 * the tenant list for the tenant label; `loadOpenTasks` also hands the fresh task list to the task
 * events. A transient failure of the user info or the cards is the
 * offline home; the session is kept.
 */

export type HomeLoadState = "loading" | "ready" | "offline" | "error";

export interface IHomeData {
    state: HomeLoadState;
    /** Message of the `error` state. */
    errorMessage: string | undefined;
    triggers: IMobileTrigger[];
    tasks: IWorkflowTaskWire[];
    tenants: TenantLookup;
    /** Pull-to-refresh is running. */
    refreshing: boolean;
    /** Counts the successful loads; images that got no answer retry when it changes. */
    generation: number;
    /**
     * User, cards, tasks and tenants. `pull` shows the refresh spinner; `reset` drops the shown
     * cards and tasks first and shows the loading state (after a tenant switch).
     */
    refresh(options?: { pull?: boolean; reset?: boolean }): void;
    refreshTasks(): void;
    /**
     * Reloads Open tasks and resolves with the loaded list (also when a newer load overtook it and
     * is the one shown); undefined when the load failed. Never rejects.
     */
    loadOpenTasks(): Promise<IWorkflowTaskWire[] | undefined>;
    refreshTriggers(): void;
    /** Only the tenant list (the tenant sheet's retry). */
    refreshTenants(): void;
}

function listData<T>(value: IListResponse<T> | undefined): T[] {
    return Array.isArray(value?.data) ? value.data : [];
}

export function useHomeData(client: ISessionClient, onUser: (user: IMobileUserInfo) => void): IHomeData {
    const [state, setState] = useState<HomeLoadState>("loading");
    const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);
    const [triggers, setTriggers] = useState<IMobileTrigger[]>([]);
    const [tasks, setTasks] = useState<IWorkflowTaskWire[]>([]);
    const [tenants, setTenants] = useState<TenantLookup>({ kind: "unknown" });
    const [refreshing, setRefreshing] = useState(false);
    const [generation, setGeneration] = useState(0);
    const mounted = useRef(true);
    const loadSeq = useRef(0);
    const taskSeq = useRef(0);
    const triggerSeq = useRef(0);
    const tenantSeq = useRef(0);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    const loadTasks = useCallback(async (): Promise<IWorkflowTaskWire[] | undefined> => {
        taskSeq.current += 1;
        const seq = taskSeq.current;
        try {
            const list = await client.apiJson<IListResponse<IWorkflowTaskWire>>("/workflows/tasks?status=open");
            if (!mounted.current) return undefined;
            const open = listData(list).filter((task) => task.status === "open");
            // An overtaken answer still serves its caller; only the newest one is shown.
            if (seq === taskSeq.current) setTasks(open);
            return open;
        } catch {
            // Keep the last list; Open tasks is a convenience.
            return undefined;
        }
    }, [client]);

    const loadTenants = useCallback(async () => {
        tenantSeq.current += 1;
        const seq = tenantSeq.current;
        try {
            const list = await client.apiJson<unknown>("/content/system/tenants");
            if (mounted.current && seq === tenantSeq.current) setTenants({ kind: "loaded", tenants: parseTenantList(list) });
        } catch (error) {
            if (error instanceof SessionEndedError || !mounted.current || seq !== tenantSeq.current) return;
            const forbidden = error instanceof HttpError && error.status === 403;
            setTenants((previous) => tenantLookupAfterFailure(previous, forbidden));
        }
    }, [client]);

    const applyFailure = useCallback((error: unknown) => {
        if (error instanceof SessionEndedError) return;
        if (isTransientError(error) || !(error instanceof HttpError)) {
            setState("offline");
            return;
        }
        setErrorMessage(error.message);
        setState("error");
    }, []);

    const loadTriggers = useCallback(async () => {
        triggerSeq.current += 1;
        const seq = triggerSeq.current;
        const list = await client.apiJson<IListResponse<IMobileTrigger>>("/workflows/mobile-triggers");
        if (mounted.current && seq === triggerSeq.current) setTriggers(listData(list));
    }, [client]);

    const refresh = useCallback((options: { pull?: boolean; reset?: boolean } = {}) => {
        loadSeq.current += 1;
        const seq = loadSeq.current;
        if (options.pull) setRefreshing(true);
        if (options.reset) {
            // Answers still under way belong to the old tenant: the sequence numbers drop them.
            setTriggers([]);
            setTasks([]);
            setErrorMessage(undefined);
            setState("loading");
        }
        void (async () => {
            const [user, cards] = await Promise.allSettled([client.loadUserInfo(), loadTriggers(), loadTasks()]);
            if (!mounted.current || seq !== loadSeq.current) return;
            setRefreshing(false);
            if (user.status === "fulfilled") onUser(user.value);
            const failure = user.status === "rejected" ? user.reason : cards.status === "rejected" ? cards.reason : undefined;
            if (failure !== undefined) {
                applyFailure(failure);
                // No tenant list this time: not "still loading" forever.
                setTenants((previous) => (previous.kind === "unknown" ? tenantLookupAfterFailure(previous, false) : previous));
                return;
            }
            setErrorMessage(undefined);
            setState("ready");
            setGeneration((current) => current + 1);
            void loadTenants();
        })();
    }, [applyFailure, client, loadTasks, loadTenants, loadTriggers, onUser]);

    const refreshTasks = useCallback(() => {
        void loadTasks();
    }, [loadTasks]);

    const refreshTriggers = useCallback(() => {
        loadTriggers().catch(() => undefined);
    }, [loadTriggers]);

    const refreshTenants = useCallback(() => {
        setTenants((previous) => (previous.kind === "failed" ? { kind: "unknown" } : previous));
        void loadTenants();
    }, [loadTenants]);

    useEffect(() => {
        refresh();
    }, [refresh]);

    return { state, errorMessage, triggers, tasks, tenants, refreshing, generation, refresh, refreshTasks, loadOpenTasks: loadTasks, refreshTriggers, refreshTenants };
}
