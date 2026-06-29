/**
 * Deterministic context names. The first segment is the initiating "place"
 * (app / form / display / workflow), the rest are instance keys — so a producer
 * (a service or workflow) can CONSTRUCT the exact context id from known facts
 * without first fetching a user's contexts.
 *
 * A context is always bound to a user (owner): the FE subscribes under the base
 * name and the websocket handshake appends the userId. A backend producer
 * targets the same per-user context via `forUser(base, userId)`.
 */
export const contextName = {
    /** The app-shell root context (currentUser, navigation). */
    app: (): string => 'app',
    /** A form instance. `contentId` is the record hid, or 'new' for a create. */
    form: (formHid: string, contentId: string): string => `form:${formHid}:${contentId}`,
    /** A display instance. */
    display: (displayHid: string, contentId: string): string => `display:${displayHid}:${contentId}`,
    /** A workflow run. */
    workflowRun: (runId: string): string => `workflow:${runId}`,

    /**
     * The full per-user context id: the base name plus the userId, matching the
     * websocket handshake (`{name}:{userId}`). Used by a backend producer to
     * target the exact context a given user subscribes to.
     */
    forUser: (baseName: string, userId: string): string => `${baseName}:${userId}`,
};
