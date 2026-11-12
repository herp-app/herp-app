import type { ISystemLog } from "./systemLog.js";
import { statusOf } from "../mails/herpSource.js";
import { termKeyOf, userKeywords } from "./keywords.js";

/**
 * @file The tags of mails as terms of the vocabulary "mailTags". The field
 * `mailTags` holds term keys, and the core refuses a key that is not a term
 * once the vocabulary exists. So before the app writes the tags of a mail it
 * finds the term of each IMAP keyword, adds a missing one (with the keyword as
 * its label) and creates the vocabulary when there is none. The app also
 * makes sure the vocabulary exists before any mail has a tag (ensure), so the
 * mailbox form can offer its terms for the import rule.
 *
 * The key of a term is made by the core from its first label and never
 * changes; the label can be renamed by an admin. So a keyword can fit more
 * than one term: the key the core makes of it (termKeyOf, upper or lower case
 * does not matter), a label equal to the keyword, the key the core gave back
 * when the app added it. Of these the mail keeps the one it already holds,
 * else the first active one. Only when every fitting term was retired by an
 * admin the keyword is left out (and told once in the console); it is not
 * added again. A retired term a stored mail already holds stays on the mail,
 * at its place in the list: the core takes a retired key only where the
 * record held it.
 *
 * Vocabularies belong to no tenant, so one memory serves every mailbox. Each
 * pass of a folder reads the vocabulary once, at its first tag (or at the
 * start when the import rule needs the terms), and only missing terms are
 * added. Passes that start together share one read, so they do not create
 * the vocabulary twice. When the vocabulary cannot be read or written the
 * mail gets no tags (undefined), the failure goes into the system log once,
 * and receiving goes on.
 */

/** The vocabulary of the tags. */
export const TAG_VOCABULARY = "mailTags";

/** Its label when the app creates it. */
const TAG_VOCABULARY_LABEL = "Mail tags";

/** The system log's subject of a failing vocabulary. */
const LOG_SUBJECT = "vocabulary:mailTags";

/** One term as the vocabulary record holds it. */
export interface ITagTerm {
    label?: string;
    /** false: retired by an admin, the core refuses it for new input. */
    active?: boolean;
}

/** A vocabulary record: its hid and its terms by key. */
export interface ITagVocabularyRecord {
    hid: string;
    terms: Record<string, ITagTerm>;
}

/** The calls on herp's vocabularies the tags need (HerpMailSource; a fake in specs). */
export interface ITagVocabularySource {
    /** The vocabulary of this name, or undefined when there is none. */
    vocabulary(name: string): Promise<ITagVocabularyRecord | undefined>;
    createVocabulary(name: string, label: string): Promise<ITagVocabularyRecord>;
    /** Adds a term with this label (or finds the one with this label) and gives back its key. */
    addVocabularyTerm(vocabulary: string, label: string): Promise<{ key: string; label: string }>;
}

/** The tags of one pass of a folder. */
export interface ITagResolver {
    /**
     * The term keys of the user keywords among these flags, each once. A keyword whose terms are all
     * retired is left out. `held` are the tags the mail holds now: a term it holds is kept, also a
     * retired one, and a retired one stays at its place. Undefined when the vocabulary failed: the
     * mail then gets no tags.
     */
    keysOf(flags: Iterable<string>, held?: readonly string[]): Promise<string[] | undefined>;
    /** Reads the vocabulary for isTermOf (the pass's one read). A failure is left to keysOf to tell. */
    load(): Promise<void>;
    /** Whether a keyword fits the term of this key, by the vocabulary load() read; false before it. */
    isTermOf(keyword: string, key: string): boolean;
}

export interface ITagVocabulary {
    /** Starts a pass: the vocabulary is read at most once in it. */
    pass(): ITagResolver;
    /**
     * Makes sure the vocabulary exists, also before any mail has a tag: it is created when missing.
     * Once it was found, nothing is asked anymore. A failure is told in the system log, never thrown.
     */
    ensure(): Promise<void>;
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * Puts the retired keys back at the places the mail held them, the core takes them nowhere else.
 * Active keys fill the other places. A retired key whose place lies beyond the new list (tags
 * before it were removed) cannot stay and is dropped.
 */
function arrange(keys: string[], held: readonly string[], terms: Record<string, ITagTerm>): string[] {
    const retired = keys
        .filter((key) => terms[key]?.active === false)
        .map((key) => ({ key, index: held.indexOf(key) }))
        .sort((first, second) => second.index - first.index);
    if (retired.length === 0) return keys;
    let length = keys.length;
    const dropped = new Set<string>();
    for (const { key, index } of retired) {
        if (index < length) break;
        dropped.add(key);
        length--;
    }
    const placed = new Map(retired.filter(({ key }) => !dropped.has(key)).map(({ key, index }) => [index, key]));
    const free = keys.filter((key) => terms[key]?.active !== false);
    const result: string[] = [];
    let next = 0;
    for (let index = 0; index < length; index++) {
        const key = placed.get(index) ?? free[next++];
        if (key !== undefined) result.push(key);
    }
    return result;
}

export class MailTagVocabulary implements ITagVocabulary {

    /** Keys the core gave back for added keywords, by the keyword in lower case. */
    private readonly _added = new Map<string, string>();

    /** Retired keywords already told, in lower case. */
    private readonly _told = new Set<string>();

    /** The read (and create) in flight: passes that start while it runs wait for it instead of asking again. */
    private _reading?: Promise<Record<string, ITagTerm>>;

    /** Whether the vocabulary was found or created once: ensure() then asks nothing. */
    private _exists = false;

    constructor(private readonly _source: ITagVocabularySource, private readonly _log: ISystemLog, private readonly _warn: (message: string) => void = (message) => console.warn(`[email] ${message}`)) {}

    public pass(): ITagResolver {
        // A failed read stays failed for the pass: every mail of it would only fail again.
        let terms: Promise<Record<string, ITagTerm>> | undefined;
        let loaded: Record<string, ITagTerm> | undefined;
        // The pass's own copy: what it learns (an added term) is not seen by the other passes.
        const termsOfPass = () => (terms ??= this._shared().then((found) => (loaded = { ...found })));
        return {
            keysOf: async (flags, held = []) => {
                const keywords = userKeywords(flags);
                if (keywords.length === 0) return [];
                try {
                    const keys = await this._keysOf(keywords, await termsOfPass(), held);
                    this._log.resolved(LOG_SUBJECT);
                    return keys;
                } catch (e) {
                    this._failed(e);
                    return undefined;
                }
            },
            load: async () => {
                try {
                    await termsOfPass();
                } catch {
                    // keysOf tells it, and the rule falls back to the keyword itself (see keywords.ts).
                }
            },
            isTermOf: (keyword, key) => {
                if (!loaded) return false;
                const wanted = key.trim().toLowerCase();
                return this._candidates(keyword, loaded).some((candidate) => candidate.toLowerCase() === wanted);
            },
        };
    }

    public async ensure(): Promise<void> {
        if (this._exists) return;
        try {
            await this._shared();
            this._log.resolved(LOG_SUBJECT);
        } catch (e) {
            this._failed(e);
        }
    }


    private _failed(error: unknown): void {
        this._log.error(LOG_SUBJECT, `The tags could not be checked against the vocabulary "${TAG_VOCABULARY}", mails are stored without tags until it works again: ${messageOf(error)}`);
    }

    /** The read in flight, or a new one. */
    private _shared(): Promise<Record<string, ITagTerm>> {
        if (this._reading) return this._reading;
        const reading = this._read();
        this._reading = reading;
        const done = () => {
            if (this._reading === reading) this._reading = undefined;
        };
        reading.then(done, done);
        return reading;
    }

    /** The terms of the vocabulary; it is created when it is missing. */
    private async _read(): Promise<Record<string, ITagTerm>> {
        const found = await this._source.vocabulary(TAG_VOCABULARY);
        if (found) {
            this._exists = true;
            return found.terms;
        }
        let created: ITagVocabularyRecord;
        try {
            created = await this._source.createVocabulary(TAG_VOCABULARY, TAG_VOCABULARY_LABEL);
        } catch (e) {
            // Another process may have created it a moment earlier.
            const again = await this._source.vocabulary(TAG_VOCABULARY);
            if (!again) throw e;
            created = again;
        }
        this._exists = true;
        return created.terms;
    }

    /** The keys of some keywords; a missing term is added, and `terms` learns it for the rest of the pass. */
    private async _keysOf(keywords: string[], terms: Record<string, ITagTerm>, held: readonly string[]): Promise<string[]> {
        const keys: string[] = [];
        for (const keyword of keywords) {
            let key = this._choose(keyword, terms, held);
            if (key === undefined) {
                try {
                    const added = await this._source.addVocabularyTerm(TAG_VOCABULARY, keyword);
                    key = added.key;
                    this._added.set(keyword.toLowerCase(), key);
                    terms[key] = { ...terms[key], label: terms[key]?.label ?? added.label };
                } catch (e) {
                    key = await this._afterRefusal(e, keyword, terms, held);
                }
            }
            if (terms[key]?.active === false && !held.includes(key)) {
                this._retired(keyword);
                continue;
            }
            if (!keys.includes(key)) keys.push(key);
        }
        return arrange(keys, held, terms);
    }

    /**
     * The core refused to add a term. It does so for a label whose term an admin retired in the
     * meantime, but also when the vocabulary is gone or the request is wrong. So the vocabulary is
     * read again: when it now has a term for the keyword, that one counts (a retired one is left out
     * by the caller). Anything else is a failure of the vocabulary.
     */
    private async _afterRefusal(error: unknown, keyword: string, terms: Record<string, ITagTerm>, held: readonly string[]): Promise<string> {
        const status = statusOf(error);
        if (status !== 400 && status !== 422) throw error;
        const again = await this._source.vocabulary(TAG_VOCABULARY);
        if (!again) throw error;
        Object.assign(terms, again.terms);
        const key = this._choose(keyword, terms, held);
        if (key === undefined) throw error;
        return key;
    }

    /** The term a keyword takes: the one the mail holds, else the first active one, else a retired one. */
    private _choose(keyword: string, terms: Record<string, ITagTerm>, held: readonly string[]): string | undefined {
        const candidates = this._candidates(keyword, terms);
        return candidates.find((key) => held.includes(key))
            ?? candidates.find((key) => terms[key]?.active !== false)
            ?? candidates[0];
    }

    /**
     * The keys of the terms a keyword fits, in this order: the key the core makes of it, the same key
     * in another case, a label equal to the keyword, the key the core gave back when the app added it.
     */
    private _candidates(keyword: string, terms: Record<string, ITagTerm>): string[] {
        const lower = keyword.trim().toLowerCase();
        const found: string[] = [];
        const take = (key: string | undefined) => {
            if (key !== undefined && terms[key] && !found.includes(key)) found.push(key);
        };
        const derived = termKeyOf(keyword);
        if (derived !== undefined) {
            take(derived);
            for (const key of Object.keys(terms)) if (key.toLowerCase() === derived.toLowerCase()) take(key);
        }
        for (const [key, term] of Object.entries(terms)) if ((term.label ?? "").trim().toLowerCase() === lower) take(key);
        take(this._added.get(lower));
        return found;
    }

    /** Tells once that a keyword's term was retired: the keyword is left out of the tags. */
    private _retired(keyword: string): void {
        const lower = keyword.toLowerCase();
        if (this._told.has(lower)) return;
        this._told.add(lower);
        this._warn(`The tag "${keyword}" is retired in the vocabulary "${TAG_VOCABULARY}" and is left out of the tags of mails.`);
    }
}
