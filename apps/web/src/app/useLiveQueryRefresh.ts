import { useQueryClient } from "@tanstack/react-query";
import useSystemEvents from "../utils/socket/useSystemEvents";

/**
 * @file `useLiveQueryRefresh`: refetches react-query data when the server announces content or
 * configuration changes. Shared by the desktop app and the mobile entry.
 */

const CHANGED = ["create", "update", "delete"];

/**
 * Keeps the react-query cache in step with the server's event stream: content updates refetch
 * the record's queries, configuration changes refetch the config families built from them.
 * Mounted once per entry (desktop App, mobile entry) — every surface that renders forms,
 * displays or views needs it, because config queries never go stale on their own.
 */
export default function useLiveQueryRefresh(): void {
    const queryClient = useQueryClient();

    // When content updates from backend, clear all queries from cache with the url of the content
    // Consider: This handles not a reload when the contend appears inside a listing of a view. Each view must handle this by its own.
    useSystemEvents(["content"], ["update"], (updateEvent) => {
        if (!updateEvent.payload?.content || !updateEvent.payload.content.startsWith("Content__")) return;
        const [, bundle, entity] = updateEvent.payload.content.split(".")[0].split("__");
        if (!bundle || !entity) return;

        const queryKey = [`/content/${bundle}/${entity}/${updateEvent.id}`];
        queryClient.refetchQueries({ queryKey, exact: false });
    });

    // Configuration changes arrive under one source pattern — [type, bundle, name] — whatever wrote
    // them: a designer, an app delivering its bundle, or an operator editing a yml and asking for
    // a reload. The api rebuilds its registries before announcing, so an event means the new state
    // is there to be fetched. Necessary because useConfiguration holds every config query with
    // staleTime Infinity: without this nothing would ever refetch on its own.
    // Matched on the key's string prefix, not with queryKey: react-query compares key *elements*, so
    // ["/displays"] would never match a query keyed ["/displays/Display.123"] — and the per-object
    // queries are exactly the ones a rendered display or form is built from. Refetching a type's
    // whole family on one change of that type is deliberately blunt: config collections are small,
    // and under-refetching is unrecoverable here because useConfiguration never goes stale on its own.
    const refetchConfig = (collection: string) => () => {
        queryClient.refetchQueries({
            predicate: (query) => {
                const key = query.queryKey[0];
                return typeof key === "string" && (key === collection || key.startsWith(`${collection}/`));
            },
        });
    };

    useSystemEvents(["display"], CHANGED, refetchConfig("/displays"));
    useSystemEvents(["view"], CHANGED, refetchConfig("/views"));
    useSystemEvents(["form"], CHANGED, refetchConfig("/forms"));
    useSystemEvents(["layout"], CHANGED, refetchConfig("/layouts"));
    useSystemEvents(["dashboard"], CHANGED, refetchConfig("/dashboards"));
    useSystemEvents(["persona"], CHANGED, refetchConfig("/personas"));

    // A field or entity change reaches further than its own collection: a form, display or view is
    // delivered with the entity *embedded* (FormResolver populates `output.entity` in full), so its
    // payload carries a copy of the field set. Refetching only /entities would leave a form
    // validating against a field the entity no longer has — and a required field with no widget to
    // fill makes the form unsavable with nothing to show for it.
    const refetchFieldConsumers = () => {
        refetchConfig("/entities")();
        refetchConfig("/fields")();
        refetchConfig("/forms")();
        refetchConfig("/displays")();
        refetchConfig("/views")();
    };
    useSystemEvents(["entity"], CHANGED, refetchFieldConsumers);
    useSystemEvents(["field"], CHANGED, refetchFieldConsumers);

    // An app that was installed, updated or re-registered delivers its widget types anew — above
    // all with a new bundle url (the url carries the installed version). Without the refetch a
    // rendered app widget kept the old url, and so the old bundle, until the page was reloaded.
    useSystemEvents(["app"], CHANGED, refetchConfig("/fieldWidgets/types"));
}
