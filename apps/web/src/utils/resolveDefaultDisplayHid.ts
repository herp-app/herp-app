import type { QueryClient } from "@tanstack/react-query";
import type { IDisplay, IEntity } from "herp-types";
import { queryClient as appQueryClient } from "./queryClient";
import { getHid } from "./helper";

/**
 * @file Resolving which display shows a record: parse the entity out of a content hid, fetch the
 * entity, and pick its default display (fallback: its first display). Shared by `goToContent` and
 * the mobile display screen.
 */

/** Bundle and entity name of a content hid (`Content__<bundle>__<entity>.<id>`); the entity name
 *  may itself contain `__`. Undefined for anything that is not a content hid. */
export function contentEntityRef(contentHid: string): { bundle: string; entityName: string } | undefined {
    const parts = String(contentHid).split(".")[0].split("__");
    if (parts[0] !== "Content" || parts.length < 3) return undefined;
    return { bundle: parts[1], entityName: parts.slice(2).join("__") };
}

/** The entity of a content hid, read through the (cached) config query. Undefined when the hid is
 *  no content hid or the entity cannot be loaded. */
export async function fetchContentEntity(contentHid: string, client: QueryClient = appQueryClient): Promise<IEntity | undefined> {
    const ref = contentEntityRef(contentHid);
    if (!ref) return undefined;
    try {
        return await client.fetchQuery<IEntity>({
            queryKey: [`/entities/${ref.bundle}/${ref.entityName}`],
            staleTime: Infinity,
        });
    } catch {
        return undefined;
    }
}

/**
 * The display a record of `entity` opens in: the entity's `defaultDisplay`, else the first
 * Display registered for the entity. Undefined when the entity has none (or none can be loaded).
 */
export async function resolveDefaultDisplayHid(
    entity: Pick<IEntity, "_hid" | "defaultDisplay"> | undefined,
    client: QueryClient = appQueryClient,
): Promise<string | undefined> {
    const explicit = entity?.defaultDisplay ? getHid(entity.defaultDisplay) : "";
    if (explicit) return explicit;
    if (!entity?._hid) return undefined;
    try {
        const filter = JSON.stringify({ fields: { entity: { $eq: String(entity._hid) } } });
        const res = await client.fetchQuery<IDisplay[] | { data: IDisplay[] }>({
            queryKey: [`/displays`, `filter=${filter}`],
            staleTime: Infinity,
        });
        const list = Array.isArray(res) ? res : res?.data;
        return list && list[0]?._hid ? String(list[0]._hid) : undefined;
    } catch {
        return undefined;
    }
}
