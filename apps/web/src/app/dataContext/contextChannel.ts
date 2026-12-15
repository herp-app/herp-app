import type { IValues } from "herp-types";
import { useCallback, useContext, useMemo } from "react";
import { atom, useAtomValue, useSetAtom } from "jotai";
import isEqual from "lodash/isEqual";
import { useFormId } from "../../components/forms/formContext/hooks";
import { channelKey } from "./channelKey";
import { DataContextChainContext, dataContextInstancesAtom } from "./DataContext";

/**
 * @file Widget channels (herp-widget 1.7.0): a namespaced key in the data context through which
 * widgets, also of different apps, share a passing state, e.g. "a price provider is computing".
 * A channel is a map of entries; each writer sets or removes only its own entry. Inside a form the
 * channel belongs to that form instance, so two forms in one scope keep apart. A writer writes into
 * the innermost scope, a reader finds the channel in the nearest scope of its chain that has it.
 * A channel is never saved and never synced (see `syncableData`). The app that names a namespace
 * documents the shape of its entries; every writer keeps to it.
 */

type Entries = Record<string, unknown>;

/** What a reader sees while no entry is set: one stable empty map. */
const NO_ENTRIES: Readonly<Record<string, never>> = Object.freeze({});

/** Sets (or with `value` null removes) one entry of a channel in one scope. Idempotent. */
const setChannelEntryAtom = atom(null, (get, set, p: { instanceId: string; key: string; entry: string; value: unknown }) => {
    const all = get(dataContextInstancesAtom);
    const instance = all[p.instanceId];
    if (!instance) return;
    const current = (instance.data[p.key]?.values ?? {}) as Entries;
    const unchanged = p.value === null ? !(p.entry in current) : isEqual(current[p.entry], p.value);
    if (unchanged) return;
    const { [p.entry]: _, ...rest } = current;
    const next: Entries = p.value === null ? rest : { ...rest, [p.entry]: p.value };
    const data = { ...instance.data };
    if (Object.keys(next).length === 0) {
        delete data[p.key];
    } else {
        data[p.key] = { values: next as IValues, schema: {} };
    }
    set(dataContextInstancesAtom, { ...all, [p.instanceId]: { ...instance, data } });
});

/** The entries of the channel `namespace` the widget renders in; re-renders only when they change. */
export function useContextChannel<T = unknown>(namespace: string): Readonly<Record<string, T>> {
    const chain = useContext(DataContextChainContext);
    const key = channelKey(namespace, useFormId());
    const entriesAtom = useMemo(() => atom((get): Readonly<Record<string, T>> => {
        const instances = get(dataContextInstancesAtom);
        for (const instanceId of chain) {
            const slot = instances[instanceId]?.data[key];
            if (slot) return slot.values as unknown as Record<string, T>;
        }
        return NO_ENTRIES;
    }), [chain, key]);
    return useAtomValue(entriesAtom);
}

/** Sets one entry of the channel `namespace`, or removes it with `null`. A stable callback. */
export function useSetContextChannel<T = unknown>(namespace: string): (entry: string, value: T | null) => void {
    const instanceId = useContext(DataContextChainContext)[0];
    const key = channelKey(namespace, useFormId());
    const setEntry = useSetAtom(setChannelEntryAtom);
    return useCallback((entry: string, value: T | null) => {
        if (!instanceId) return;
        setEntry({ instanceId, key, entry, value });
    }, [instanceId, key, setEntry]);
}
