import type { ISchema, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { useAtomValue } from 'jotai';
import { userAtom } from '../../components/user/UserContext';
import { useDataContextSet, useDataContextClear } from './DataContext';

/**
 * @file Publishes the session's user as the root `currentUser` data context (client-owned, never
 * synced to the server).
 */

/** Canonical reference type for user fields (see Field.tsx widget selection). */
const USER_REFERENCE_TYPE = 'Content__system__users';

/**
 * Publishes the logged-in user into the global `currentUser` data context.
 * Mounted inside the root DataContextProvider so — via the merged-chain
 * resolution — it stays available everywhere (forms, displays, designers,
 * view filters). Lets users filter/sort by the current user, e.g. a view
 * default filter `assignedTo == {{context(currentUser:/currentUser)}}`.
 *
 * The `currentUser` field is a `reference` to the users content type so it is
 * accepted as a value for user reference fields in the data-input pill picker.
 *
 * Client-owned by contract (`synced: false`, like `currentTenant`): the value
 * never goes into the shared `/context/root` document, and the documents the
 * server sends there never remove it. That matters because this publisher
 * writes once per user, and the session's user usually arrives between the
 * socket's connect and the server's `document-init` — a document that knows
 * nothing of it and must not be able to wipe it.
 */
export default function CurrentUserContextPublisher() {
    const user = useAtomValue(userAtom);
    const [setContext] = useDataContextSet('currentUser');
    const clearContext = useDataContextClear('currentUser');

    const schema = useMemo<ISchema>(() => ({
        currentUser: {
            _hid: '__currentUserRef__',
            type: 'field',
            fieldType: 'reference',
            name: 'currentUser',
            label: 'Current user',
            reference: { type: USER_REFERENCE_TYPE },
        } as unknown as ISchema[string],
        realName: {
            _hid: '__currentUserRealName__',
            type: 'field',
            fieldType: 'string',
            name: 'realName',
            label: 'Current user name',
        } as unknown as ISchema[string],
    }), []);

    const userHid = user?._hid ? String(user._hid) : '';
    const realName = user?.realName ?? '';

    useEffect(() => {
        if (!userHid) return; // not logged in yet — nothing to publish
        setContext({
            _hid: userHid,
            currentUser: userHid,
            realName,
        } as unknown as IValues, schema);
    }, [userHid, realName, schema, setContext]);

    // Clear ONLY on unmount, in a separate effect: a cleanup on the publish
    // effect would also run when the user/realName CHANGES, where React flushes
    // cleanup + setup in one pass — a deferred clear (queueMicrotask) then
    // fired AFTER the fresh publish and deleted it (same latent race as the
    // tenant publisher). A change now only overwrites the key idempotently.
    useEffect(() => clearContext, [clearContext]);

    return null;
}
