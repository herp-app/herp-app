import type { IMailbox } from "../mails/herpSource.js";

/**
 * @file IMAP keywords as tags. A mail on the server carries flags: system
 * flags start with a backslash (\Seen, \Flagged …), everything else is a
 * keyword. Some keywords are technical markers that clients and servers set
 * for themselves ($Forwarded, $Junk, Apple's colour bits …); the rest are the
 * user's tags, which herp keeps in `mailTags` as terms of a vocabulary (see
 * tagVocabulary). Also decides by the flags whether an inbox mail passes the
 * mailbox's import rule (with the terms of the vocabulary when the caller
 * hands them over), and whether the server marked it as junk. All functions
 * are pure.
 */

/** Keywords that mark a state for clients and servers, not a tag a person set. Lower case. */
export const TECHNICAL_KEYWORDS: ReadonlySet<string> = new Set([
    "$forwarded",
    "$mdnsent",
    "$junk",
    "$notjunk",
    "junk",
    "notjunk",
    "nonjunk",
    "$phishing",
    "$submitpending",
    "$submitted",
    // Apple Mail keeps the colour of its flag in these three bits.
    "$mailflagbit0",
    "$mailflagbit1",
    "$mailflagbit2",
]);

/** Keywords that say the server or a client took the mail for junk. Lower case. */
const JUNK_KEYWORDS: ReadonlySet<string> = new Set(["$junk", "junk"]);

/**
 * The user's tags among a mail's flags: no system flag, no technical marker, each tag once (the
 * first spelling wins when two differ only in case), sorted without regard to case.
 */
export function userKeywords(flags: Iterable<string>): string[] {
    const tags = new Map<string, string>();
    for (const flag of flags) {
        const tag = flag.trim();
        if (tag.length === 0 || tag.startsWith("\\")) continue;
        const lower = tag.toLowerCase();
        if (TECHNICAL_KEYWORDS.has(lower) || tags.has(lower)) continue;
        tags.set(lower, tag);
    }
    return [...tags.entries()].sort(([first], [second]) => (first < second ? -1 : first > second ? 1 : 0)).map(([, tag]) => tag);
}

/** Whether two lists hold the same tags, in any order. The spelling counts: a renamed tag is a change. */
export function sameKeywords(first: string[], second: string[]): boolean {
    if (first.length !== second.length) return false;
    const sorted = (tags: string[]) => [...tags].sort();
    const left = sorted(first);
    const right = sorted(second);
    return left.every((tag, index) => tag === right[index]);
}

/** Whether a flag marks the mail as junk ($Junk or Junk, in any case). */
export function isJunk(flags: Iterable<string>): boolean {
    for (const flag of flags) {
        if (JUNK_KEYWORDS.has(flag.trim().toLowerCase())) return true;
    }
    return false;
}

/**
 * The key the core makes of a label (VocabularyResolver.toTermKey) when the key is still free:
 * accents dropped, "ß" as "ss", every run of other characters removed and the next letter upper
 * case, leading digits removed, the first letter lower case. Undefined when nothing is left — the
 * core then makes "term", which says nothing about the keyword.
 */
export function termKeyOf(keyword: string): string | undefined {
    const base = keyword
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/ß/g, "ss")
        .replace(/[^A-Za-z0-9]+(.)?/g, (_all, next?: string) => (next ? next.toUpperCase() : ""))
        .replace(/^[0-9]+/, "");
    return base.length > 0 ? `${base[0]?.toLowerCase() ?? ""}${base.slice(1)}` : undefined;
}

/**
 * Whether a flag is the tag of a term key: the keyword itself, or the keyword the core makes this
 * key of (see termKeyOf). Upper or lower case does not matter.
 */
function isTag(flag: string, key: string): boolean {
    const keyword = flag.trim();
    return keyword.toLowerCase() === key || termKeyOf(keyword)?.toLowerCase() === key;
}

/**
 * Whether a keyword fits the term of a key by the vocabulary itself (its label, or a key the core
 * made in another way than termKeyOf); see tagVocabulary. Left out, only the keyword counts.
 */
export type TermMatcher = (keyword: string, key: string) => boolean;

/**
 * Whether a mail with these flags matches the mailbox's import rule: "all" always, "keyword" when
 * it carries the rule's tag (a term key, see isTag and `termOf`; a rule without a tag matches
 * nothing), "anyKeyword" when it carries any user tag. Junk is not looked at here (see passesInbox).
 */
export function matchesRule(mailbox: Pick<IMailbox, "importRule" | "importTag">, flags: Iterable<string>, termOf?: TermMatcher): boolean {
    if (mailbox.importRule === "all") return true;
    const list = [...flags];
    if (mailbox.importRule === "anyKeyword") return userKeywords(list).length > 0;
    const wanted = mailbox.importTag?.trim().toLowerCase();
    if (!wanted) return false;
    return userKeywords(list).some((flag) => isTag(flag, wanted) || termOf?.(flag, wanted) === true);
}

/** Whether an inbox mail with these flags comes into herp: not junk, and it matches the rule. */
export function passesInbox(mailbox: Pick<IMailbox, "importRule" | "importTag">, flags: Iterable<string>, termOf?: TermMatcher): boolean {
    const list = [...flags];
    return !isJunk(list) && matchesRule(mailbox, list, termOf);
}
