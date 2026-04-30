import type { IListResponse } from 'herp-types';

/**
 * Normalize list responses at the boundary. Convention is `IListResponse<T>`
 * but a few legacy endpoints still return a raw array — handle both until
 * the API is fully migrated.
 */
export function unwrapList<T>(response: T[] | IListResponse<T> | undefined | null): T[] {
    if (!response) return [];
    if (Array.isArray(response)) return response;
    return response.data ?? [];
}

export type ListResponse<T> = T[] | IListResponse<T>;
