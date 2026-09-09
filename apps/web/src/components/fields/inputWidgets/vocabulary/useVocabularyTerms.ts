import type { IFieldVocabularyOptions } from 'herp-types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Axios from 'axios';
import Config from '../../../../Config';
import { useT } from '../../../translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import useSystemEvents from '../../../../utils/socket/useSystemEvents';

interface ITerm {
    label?: string;
    active?: boolean;
}

interface IVocabularyResponse {
    vocabulary: string;
    terms: Record<string, ITerm>;
    abilities: { extend: boolean; manage: boolean };
}

/** What the pickers work with: the stored key plus its readable label. */
export interface IVocabularyOption {
    key: string;
    label: string;
    /** Set on the synthetic "add this" entry. */
    create?: boolean;
}

type Args = {
    /** The vocabulary hid (legacy: name) the field is bound to. */
    vocabulary?: string;
    /** The field's options — reads `allowedTerms` and `allowExtend`. */
    fieldOptions?: IFieldVocabularyOptions;
    /** Keys the record currently stores (one or many) — they stay offered
     *  even when deactivated or outside the curated subset. */
    selectedKeys: Array<string>;
};

/**
 * The shared term machinery of the vocabulary pickers: loads the list fresh,
 * follows server-side term events live, applies the curated `allowedTerms`
 * subset, keeps stored keys visible regardless of curation, and creates terms
 * through their own endpoint FIRST — a term must never come into existence as
 * a side effect of saving the surrounding record.
 */
export function useVocabularyTerms({ vocabulary, fieldOptions, selectedKeys }: Args) {
    const t = useT();
    const [creating, setCreating] = useState(false);
    /** Failure of the last "add" attempt, surfaced inline by the widget. */
    const [createError, setCreateError] = useState<string>();

    const { data, refetch } = useConfiguration<IVocabularyResponse>(
        vocabulary ? `/vocabularies/${vocabulary}` : undefined,
        // Terms are data, not configuration: another user may have added or
        // retired one since the app-wide Infinity staleTime last fetched. The
        // content event below refreshes live; the short stale time only
        // covers a missed event, so several widgets on one vocabulary in one
        // form share one fetch instead of each refetching on mount.
        { staleTime: 60_000 },
    );

    // Term changes emit content events (curation, another user's add) —
    // refresh the list live instead of waiting for the next mount. Matches by
    // hid; a legacy name-configured field simply never matches, harmlessly.
    useSystemEvents(['content'], ['update'], (event) => {
        if (vocabulary && event.payload?.content === vocabulary) {
            void refetch();
        }
    });

    // A curated subset (options.allowedTerms) pins the field to specific
    // keys — and a curated field never offers "add new": a fresh term would
    // land in the vocabulary but outside the subset, unusable right here.
    // EMPTY means unset: the settings form emits an empty list for an
    // untouched picker, which must not lock the field.
    const configuredTerms = fieldOptions?.allowedTerms;
    const allowedTerms = Array.isArray(configuredTerms) && configuredTerms.length > 0
        ? configuredTerms as Array<string>
        : undefined;
    const mayExtend = !!data?.abilities?.extend && fieldOptions?.allowExtend !== false && !allowedTerms;

    const options = useMemo<Array<IVocabularyOption>>(() => {
        const terms = data?.terms ?? {};
        return Object.entries(terms)
            // A deactivated term stays selectable only where it is already
            // stored — retiring one must not silently change existing records.
            .filter(([key, term]) => term?.active !== false || selectedKeys.includes(key))
            // The curated subset narrows the offer; stored keys stay visible
            // even outside it (same rule as deactivated terms).
            .filter(([key]) => !allowedTerms || allowedTerms.includes(key) || selectedKeys.includes(key))
            .map(([key, term]) => ({ key, label: String(term?.label ?? key) }));
    }, [data, selectedKeys, allowedTerms]);

    /**
     * A stored key we do not know is most likely a term another user just
     * added — collaboration hands over the key, not the list. Reload once per
     * unknown key so the label appears instead of the raw key; once per key,
     * because a term that is genuinely gone would otherwise refetch forever.
     */
    const reloadedForRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        if (!data?.terms) return;
        for (const key of selectedKeys) {
            if (!key || key in data.terms || reloadedForRef.current.has(key)) continue;
            reloadedForRef.current.add(key);
            void refetch();
            return;
        }
    }, [selectedKeys, data, refetch]);

    const clearCreateError = useCallback(() => setCreateError(undefined), []);

    /** Creates the term and returns its key — undefined when it failed (the
     *  error is surfaced through `createError`). */
    const createTerm = useCallback(async (label: string): Promise<string | undefined> => {
        setCreating(true);
        setCreateError(undefined);
        try {
            const response = await Axios.post<{ key: string }>(
                `${Config.backend_uri}/vocabularies/${vocabulary}/terms`,
                { label },
            );
            await refetch();
            return response.data.key;
        } catch (caught) {
            // Surfaced inline: the server's message (a retired term, a missing
            // permission) belongs to the input, not to a notification.
            const response = (caught as { response?: { data?: { errorText?: string; message?: string } } })?.response?.data;
            setCreateError(response?.errorText ?? response?.message ?? t('The value could not be added.'));
            return undefined;
        } finally {
            setCreating(false);
        }
    }, [vocabulary, refetch, t]);

    return { options, mayExtend, creating, createError, clearCreateError, createTerm };
}
