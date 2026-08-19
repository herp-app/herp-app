import { queryClient } from "./queryClient";
import { clearAccessToken } from "./tokenManager";
import { resetSockets } from "./socket/useSocketConnection";
import { clearUserScopedStorage } from "./session/userScopedStorage";

/**
 * Wipes the non-React parts of a session: everything that lives in module state
 * and would otherwise outlive the signed-out user.
 *
 * Configuration queries are cached with `staleTime: Infinity` (see
 * `useConfiguration`), so without clearing the cache the next user would be
 * served the previous user's personas, menus and schemas — permission-filtered
 * for someone else. The access token and the open sockets leak the same way, the
 * latter even actively: a socket is authenticated server-side at connect time.
 *
 * The React side (jotai atoms, component state) is reset separately by swapping
 * the session store, see `SessionScope`.
 *
 * @param options.clearPersistedState also drop the persisted UI state (personas,
 *  tabs, views). False when the same user is expected to sign back in — losing
 *  their workspace to a mere session expiry would be gratuitous.
 */
export function resetClientState(options: { clearPersistedState: boolean }) {
    clearAccessToken();
    queryClient.clear();
    resetSockets();

    if (options.clearPersistedState) {
        clearUserScopedStorage();
    }
}
