import { useQueryClient } from "@tanstack/react-query";
import useSystemEvents from "../utils/socket/useSystemEvents";
import { CONFIG_TYPES, parseContentHid } from "herp-types";
import { refreshAppQueries } from "../sections/admin/apps/appQueries";

/**
 * @file `useLiveQueryRefresh`: refetches react-query data when the server announces content or
 * configuration changes (a record's queries by the hid the content event names, a config type's
 * query families by the `liveRefresh` of its CONFIG_TYPES row, the queries of an app whose state
 * changed by `app:state`). Shared by the desktop app and the mobile entry.
 */

const CHANGED = ["create", "update", "delete"];

const LIVE_REFRESH_BY_TYPE = new Map<string, ReadonlyArray<string>>(
    CONFIG_TYPES.map((row): [string, ReadonlyArray<string>] => [row.type, row.liveRefresh]),
);

/**
 * The query key prefix of a record a content event names (`payload.content`, its hid): the key
 * `useContentById` reads it under (`/content/<bundle>/<entity>/<hid>`, followed by its populate
 * options). Undefined for anything that is no content hid.
 */
export function contentQueryKeyOf(content: unknown): [string] | undefined {
    if (typeof content !== "string" || content.length === 0) return undefined;
    const ref = parseContentHid(content);
    if (!ref?.bundle || !ref.entity) return undefined;
    return [`/content/${ref.bundle}/${ref.entity}/${content}`];
}

/**
 * The query families a config event refetches, by its source: the `liveRefresh` of the type the
 * first element names exactly, so a `layoutEmbedded` is no `layout`. Nothing for a source that names
 * no config type (a content event's, or none at all).
 */
export function configFamiliesOf(source: ReadonlyArray<string> | undefined): ReadonlyArray<string> {
    return LIVE_REFRESH_BY_TYPE.get(source?.[0] ?? "") ?? [];
}

/**
 * Keeps the react-query cache in step with the server's event stream: content updates refetch
 * the record's queries, configuration changes refetch the config families built from them.
 * Mounted once per entry (desktop App, mobile entry) — every surface that renders forms,
 * displays or views needs it, because config queries never go stale on their own.
 */
export default function useLiveQueryRefresh(): void {
    const queryClient = useQueryClient();

    // A content update refetches every cached query of that record — the open displays and the
    // cache a form opened later starts from (a form seeds its values once). Listings of a view are
    // not covered: each view handles its own rows.
    useSystemEvents(["content"], ["update"], (updateEvent) => {
        const queryKey = contentQueryKeyOf(updateEvent.payload?.content);
        if (!queryKey) return;
        queryClient.refetchQueries({ queryKey, exact: false });
    });

    // Configuration changes arrive under a source that starts with their type — [type, bundle, name],
    // or [app, hid] for an app's registration — whatever wrote them: a designer or an app delivering
    // its bundle. A configuration reload sends no config events, so an operator's yml edit reaches an
    // open browser only with its next page load. The api rebuilds its registries before announcing,
    // so an event means the new state is there to be fetched. Necessary because useConfiguration
    // holds every config query with staleTime Infinity: without this nothing would ever refetch on
    // its own.
    // Matched on the key's string prefix, not with queryKey: react-query compares key *elements*, so
    // ["/displays"] would never match a query keyed ["/displays/Display.123"] — and the per-object
    // queries are exactly the ones a rendered display or form is built from. Refetching a type's
    // whole family on one change of that type is deliberately blunt: config collections are small,
    // and under-refetching is unrecoverable here because useConfiguration never goes stale on its own.
    const refetchConfig = (collection: string) => {
        queryClient.refetchQueries({
            predicate: (query) => {
                const key = query.queryKey[0];
                return typeof key === "string" && (key === collection || key.startsWith(`${collection}/`));
            },
        });
    };

    // The table says how far a change reaches, and three rows reach beyond the type's own collection.
    // A field or entity change: a form, display or view is delivered with the entity *embedded*
    // (FormResolver populates `output.entity` in full), so its payload carries a copy of the field
    // set. Refetching only /entities would leave a form validating against a field the entity no
    // longer has — and a required field with no widget to fill makes the form unsavable with nothing
    // to show for it.
    // An app that was installed, updated or re-registered delivers its widget types anew — above
    // all with a new bundle url (the url carries the installed version). Without the refetch a
    // rendered app widget kept the old url, and so the old bundle, until the page was reloaded.
    useSystemEvents([], CHANGED, (changeEvent) => {
        configFamiliesOf(changeEvent.source).forEach((family) => refetchConfig(family));
    });

    // An install, update, uninstall, redeploy, start or stop changed an app: its page, health,
    // container state, ports and the pending updates are loaded again, wherever they are shown.
    // Only on `app:state`, never on `app:update`: the review GETs write the record and send
    // `app:update`, so a refresh on it would load the review again and again.
    useSystemEvents(["app"], ["state"], (stateEvent) => {
        const appId = stateEvent.payload?.content;
        if (typeof appId === "string" && appId.length > 0) {
            void refreshAppQueries(appId);
        }
    });
}
