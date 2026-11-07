/**
 * @file Row clustering engine. It groups source rows into product-proposal
 * clusters. People use them as the working basis when they create Products /
 * ProductTypes by hand. Pure module — no I/O, fully testable.
 *
 * GENERIC ENGINE: every domain-specific piece (normalization vocabulary,
 * generic form words, plural suffixes, type-suggestion heuristics, source
 * query/columns) is supplied by an {@link IClusterRules} module loaded from
 * `configuration/cluster.cjs` (unversioned domain configuration, like
 * `configuration/sync.cjs`). This file only knows the mechanics:
 *
 * 1. Label normalization: `rules.normalizeLabel(label)` turns one raw label
 *    into keyword tokens (original spelling, lowercased). The optional
 *    `rules.foldKeyToken` canonicalizes tokens for the cluster KEY only
 *    (e.g. diacritic folding), so spelling variants merge; the display label
 *    keeps the most frequent original spelling.
 *
 * 2. Cluster key: the first token. When that token is in
 *    `rules.genericKeyTokens` (a form word that alone does not identify a
 *    product family) the key takes the first TWO tokens.
 *
 * 3. Merge pass (small, deliberately conservative):
 *    a) suffix fold: a one-token key that equals an existing key plus one of
 *       `rules.pluralSuffixes` merges into that key. Stems are never
 *       invented — the merge only happens when the stem cluster exists.
 *    b) generic collapse: two-token clusters under a generic first token
 *       that end up with a single member collapse into the bare
 *       "<generic>" cluster — the long tail of one-off rows stays visible
 *       as one diverse bucket instead of hundreds of singletons.
 *
 * 4. Per cluster: counts (all rows, active rows), top distinct values of the
 *    two generic attribute columns, top unit, sample sourceKey+label pairs,
 *    and a SUGGESTED product name + productType via the optional
 *    `rules.suggestProductName` / `rules.suggestType` hooks. Both
 *    suggestions are only hints for the manual product setup, never final.
 */

/**
 * Input row shape — already mapped from the source columns the rules module
 * declares (see `toClusterRow` in clusterRun.ts). Deliberately generic:
 * which source column feeds which field is domain configuration.
 */
export interface IClusterRow {
    id: number;
    /** Source row key shown in samples (e.g. a catalog number). */
    sourceKey: string | null;
    /** The free-text label the clustering runs on. */
    label: string | null;
    /** First aggregated attribute column (rules-defined, e.g. a material). */
    attributeA: string | null;
    /** Second aggregated attribute column (rules-defined, e.g. a size). */
    attributeB: string | null;
    /** Unit column, if the source carries one. */
    unit: string | null;
    /** Whether the row counts as active (rules-defined flag mapping). */
    active: boolean;
}

/**
 * Domain rule set for one clustering run. Loaded from
 * `configuration/cluster.cjs`; specs supply small fixture rules.
 */
export interface IClusterRules {
    /** Tokenize one raw label into keyword tokens (lowercased, cleaned). */
    normalizeLabel: (label: string) => string[];
    /**
     * Tokens (in folded form) that alone do not identify a product family —
     * they get a two-token key and drive the generic-collapse merge pass.
     */
    genericKeyTokens: string[];
    /**
     * Suffixes for merge pass a): a one-token key equal to an existing key
     * plus one of these suffixes merges into that key. Default: no merging.
     */
    pluralSuffixes?: string[];
    /**
     * Canonical fold applied to key tokens only (e.g. diacritic folding), so
     * spelling variants share one cluster. Default: identity.
     */
    foldKeyToken?: (token: string) => string;
    /** Heuristic productType suggestion. Default: empty string. */
    suggestType?: (cluster: IClusterSuggestInput) => string;
    /** Heuristic product-name suggestion. Default: capitalized label. */
    suggestProductName?: (cluster: IClusterSuggestInput) => string;
}

/** Aggregated cluster facts handed to the suggestion hooks. */
export interface IClusterSuggestInput {
    key: string;
    label: string;
    topUnit?: string;
    topAttributeA: IValueCount[];
    topAttributeB: IValueCount[];
}

export interface IValueCount {
    value: string;
    count: number;
}

export interface IClusterSample {
    sourceKey: string;
    label: string;
}

export interface ICluster {
    /** Canonical (folded) cluster key. */
    key: string;
    /** Most frequent original spelling of the key tokens (lowercase). */
    label: string;
    /** All rows in the cluster (active + inactive). */
    count: number;
    /** Rows flagged active by the rules' source mapping. */
    activeCount: number;
    /** Heuristic product-name proposal. SUGGESTION only. */
    suggestedProductName: string;
    /** Heuristic productType guess from the rules hook. SUGGESTION only. */
    suggestedProductType: string;
    /** Top distinct attributeA values with row counts (max {@link TOP_VALUES}). */
    topAttributeA: IValueCount[];
    /** Top distinct attributeB values with row counts (max {@link TOP_VALUES}). */
    topAttributeB: IValueCount[];
    /** Most frequent unit, if any row carries one. */
    topUnit?: string;
    /** Up to {@link SAMPLE_COUNT} example sourceKey + label pairs. */
    samples: IClusterSample[];
}

export interface IClusterResult {
    totalRows: number;
    clusters: ICluster[];
    /** Number of clusters with exactly one member (the long tail). */
    singleMemberClusters: number;
}

export const TOP_VALUES = 5;
export const SAMPLE_COUNT = 3;

/** Key used when normalization leaves no usable token at all. */
export const UNCLASSIFIABLE_KEY = "(unclassifiable)";

const identity = (token: string): string => token;

/**
 * Cluster key of ONE label, using the exact same mechanics as
 * {@link clusterRows} (tokenize via the rules, fold, generic two-token keys).
 * Exposed so other engine consumers (e.g. table hooks, see
 * `adapterTable/tableHooks.ts`) compute keys identically to the cluster
 * dry-run report instead of duplicating the algorithm. Note: the dataset-wide
 * merge passes of {@link clusterRows} (plural-suffix fold, generic collapse)
 * cannot apply to a single label — callers matching against a cluster REPORT
 * key set have to mirror those folds against their own key set.
 */
export function clusterKeyForLabel(
    label: string,
    rules: Pick<IClusterRules, "normalizeLabel" | "genericKeyTokens" | "foldKeyToken">,
): string {
    const tokens = rules.normalizeLabel(label ?? "");
    return buildKey(tokens, new Set(rules.genericKeyTokens), rules.foldKeyToken ?? identity).key;
}

/** Build the (canonical key, display spelling) pair for one row. */
function buildKey(
    tokens: string[],
    genericKeyTokens: Set<string>,
    fold: (token: string) => string,
): { key: string; spelling: string } {
    if (tokens.length === 0) return { key: UNCLASSIFIABLE_KEY, spelling: UNCLASSIFIABLE_KEY };
    const first = fold(tokens[0]);
    if (genericKeyTokens.has(first) && tokens.length > 1) {
        return {
            key: `${first} ${fold(tokens[1])}`,
            spelling: `${tokens[0]} ${tokens[1]}`,
        };
    }
    return { key: first, spelling: tokens[0] };
}

interface IMutableCluster {
    key: string;
    rows: IClusterRow[];
    spellings: Map<string, number>;
}

function addRow(cluster: IMutableCluster, row: IClusterRow, spelling: string): void {
    cluster.rows.push(row);
    cluster.spellings.set(spelling, (cluster.spellings.get(spelling) ?? 0) + 1);
}

function mergeInto(target: IMutableCluster, source: IMutableCluster): void {
    target.rows.push(...source.rows);
    for (const [spelling, count] of source.spellings) {
        target.spellings.set(spelling, (target.spellings.get(spelling) ?? 0) + count);
    }
}

function countValues(values: Array<string | null | undefined>): IValueCount[] {
    const counts = new Map<string, number>();
    for (const raw of values) {
        if (raw === null || raw === undefined) continue;
        const value = String(raw).trim().replace(/\s+/g, " ");
        if (value.length === 0) continue;
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

function capitalizeWords(value: string): string {
    return value
        .split(" ")
        .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
        .join(" ");
}

function finalizeCluster(mutable: IMutableCluster, rules: IClusterRules): ICluster {
    const { key, rows, spellings } = mutable;
    const label =
        [...spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ??
        key;
    const activeCount = rows.filter((r) => r.active).length;
    const topAttributeA = countValues(rows.map((r) => r.attributeA)).slice(0, TOP_VALUES);
    const topAttributeB = countValues(rows.map((r) => r.attributeB)).slice(0, TOP_VALUES);
    const topUnit = countValues(rows.map((r) => r.unit))[0]?.value;
    const samples: IClusterSample[] = rows.slice(0, SAMPLE_COUNT).map((r) => ({
        sourceKey: (r.sourceKey ?? "").trim(),
        label: (r.label ?? "").trim(),
    }));
    const suggestInput: IClusterSuggestInput = { key, label, topUnit, topAttributeA, topAttributeB };
    return {
        key,
        label,
        count: rows.length,
        activeCount,
        suggestedProductName: rules.suggestProductName?.(suggestInput) ?? capitalizeWords(label),
        suggestedProductType: rules.suggestType?.(suggestInput) ?? "",
        topAttributeA,
        topAttributeB,
        topUnit,
        samples,
    };
}

export function clusterRows(rows: IClusterRow[], rules: IClusterRules): IClusterResult {
    const genericKeyTokens = new Set(rules.genericKeyTokens);
    const fold = rules.foldKeyToken ?? identity;
    const pluralSuffixes = rules.pluralSuffixes ?? [];
    const clusters = new Map<string, IMutableCluster>();

    for (const row of rows) {
        const tokens = rules.normalizeLabel(row.label ?? "");
        const { key, spelling } = buildKey(tokens, genericKeyTokens, fold);
        let cluster = clusters.get(key);
        if (!cluster) {
            cluster = { key, rows: [], spellings: new Map() };
            clusters.set(key, cluster);
        }
        addRow(cluster, row, spelling);
    }

    // Merge pass a) — suffix fold on one-token keys, only into existing stems.
    for (const key of [...clusters.keys()]) {
        if (key.includes(" ") || key === UNCLASSIFIABLE_KEY) continue;
        for (const suffix of pluralSuffixes) {
            if (!key.endsWith(suffix) || key.length - suffix.length < 3) continue;
            const stem = key.slice(0, key.length - suffix.length);
            const target = clusters.get(stem);
            if (target) {
                mergeInto(target, clusters.get(key) as IMutableCluster);
                clusters.delete(key);
                break;
            }
        }
    }

    // Merge pass b) — collapse single-member "<generic> x" clusters into the
    // bare "<generic>" bucket.
    for (const key of [...clusters.keys()]) {
        const spaceIdx = key.indexOf(" ");
        if (spaceIdx < 0) continue;
        const first = key.slice(0, spaceIdx);
        if (!genericKeyTokens.has(first)) continue;
        const cluster = clusters.get(key) as IMutableCluster;
        if (cluster.rows.length > 1) continue;
        let target = clusters.get(first);
        if (!target) {
            target = { key: first, rows: [], spellings: new Map() };
            clusters.set(first, target);
        }
        mergeInto(target, cluster);
        clusters.delete(key);
    }

    const finalized = [...clusters.values()]
        .map((cluster) => finalizeCluster(cluster, rules))
        .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));

    return {
        totalRows: rows.length,
        clusters: finalized,
        singleMemberClusters: finalized.filter((c) => c.count === 1).length,
    };
}
