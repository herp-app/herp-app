/**
 * What a service says about one of its versions.
 *
 * A service ships one markdown file per version under its `releases/` folder, named after the
 * version it describes (`releases/1.4.0.md`). The service developer writes them; nobody generates
 * them. They exist because a diff of configuration objects tells an operator what will *change* but
 * never what it *means* — "this version needs the shipping labels re-printed" is not derivable from
 * an ensure operation.
 *
 * The service hands the file over untouched and the core parses it, so the parsing rules can change
 * without every service having to be rebuilt.
 */
export interface IServiceRelease {
    /** The version the notes belong to — the file name without its extension. */
    version: string;
    /** The file's content verbatim, frontmatter included. */
    notes: string;
}

/**
 * A release note after the core has read it.
 *
 * The frontmatter is the MDX convention: an optional `---` fenced YAML block at the top of the file.
 * A note without one is not an error — it is a plain markdown note, and everything here except
 * `version` and `body` simply stays empty. Same for a *broken* one: release notes inform, they never
 * gate an update, so a malformed block is rendered as the text it is rather than failing the update
 * that carries it.
 */
export interface IParsedServiceRelease {
    /** The version the notes belong to. */
    version: string;
    /** Frontmatter `title`; the version stands in when there is none. */
    title?: string;
    /** Frontmatter `date`, verbatim — a service decides its own format, the core does not reformat. */
    date?: string;
    /**
     * Whether this version needs the operator to do something, or takes something away.
     *
     * True only for an explicit affirmative in the frontmatter (`breaking: true`). Missing, `false`
     * or unparseable all mean false: a service that forgets to mark a breaking change is a service
     * bug, but a core that invents one would make every release look dangerous.
     */
    breaking: boolean;
    /** Any further frontmatter keys, untouched — a service may carry its own. */
    attributes: Record<string, string | number | boolean>;
    /** The markdown below the frontmatter, or the whole file when there was none. */
    body: string;
}
