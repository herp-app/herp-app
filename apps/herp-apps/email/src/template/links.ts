/**
 * @file Which links a mail may carry. The button block and the markdown block
 * both ask here, so a link is checked the same way wherever it comes from.
 */

const SAFE_LINK = /^(https?:|mailto:|tel:)/i;

/** A link a mail may carry: http(s), mailto, tel. Anything else (javascript:, a relative path) is no link. */
export function safeHref(value: string): string | undefined {
    const href = value.trim();
    return SAFE_LINK.test(href) ? href : undefined;
}
