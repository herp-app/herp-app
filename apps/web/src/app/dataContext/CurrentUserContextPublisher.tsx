import type { ISchema, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { useAtomValue } from 'jotai';
import { userAtom } from '../../components/user/UserContext';
import { useDataContextSet, useDataContextClear } from './DataContext';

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
        return () => { queueMicrotask(clearContext); };
    }, [userHid, realName, schema]); // eslint-disable-line react-hooks/exhaustive-deps

    return null;
}
