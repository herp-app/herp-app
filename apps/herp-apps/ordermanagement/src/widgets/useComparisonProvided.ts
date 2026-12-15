import { useConfiguration } from "herp-widget";
import { comparisonArticle, keepsProvidedPrices } from "../pricing/providedPrices.js";

/**
 * @file The provided prices a price table is compared with (see `keepsProvidedPrices` and
 * `comparisonArticle` in pricing/providedPrices.ts). A record that keeps provided prices of its own
 * (a variant, a product) is compared with those. A record that keeps none but names an article (a
 * customer article info, a contract price of another app) is compared with the provided prices of
 * that article, read once per article and cached. A customer price with entries of its own
 * (another app's price for its customer, with surcharges, say) is compared with those. They are for the comparison only: a table links
 * to and is priced by the record's own entries.
 */

/**
 * The list to compare with.
 * @param own    the record's own provided prices, as the form or the record holds them
 * @param schema the fields of the record's type by key, when known: it tells whether the type keeps provided prices
 * @param record the record's references to its article (`variant`, `product`) and its customer, for a customer price
 */
export function useComparisonProvided(own: unknown, schema: unknown, record: { variant?: unknown; product?: unknown; customer?: unknown } | undefined): unknown {
    const keepsOwn = keepsProvidedPrices(schema, own, record);
    const article = keepsOwn ? undefined : comparisonArticle(record);
    const { data } = useConfiguration<{ providedPrices?: unknown }>(
        article && article.provided === undefined ? article.path : undefined,
        { staleTime: 30_000 },
    );
    if (keepsOwn) return own;
    return article?.provided ?? data?.providedPrices;
}
