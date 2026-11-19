import type { IFieldEnumeration } from 'herp-types';
import { enumerationItem } from 'herp-types';

/**
 * @file The label text of one enumeration item, for both item shapes (document or label shorthand),
 * including its list symbol when present (on the item, or in `itemsMeta` of list-fed fields).
 */

/**
 * Label text for one enumeration item, including its list symbol when present
 * (itemsMeta comes from `options.itemsSource` lists). Emoji symbols (flags)
 * read as a prefix ("🇩🇪 Germany"); everything else as a parenthesized suffix
 * ("Minute (min)", "Euro (€)", "German (Deutsch)"). The symbol stays as it is (a currency sign,
 * a language's own name); `translateSymbol` translates it too, for the measure units that the
 * field shows translated ("Stück (Stk)").
 */
export function enumerationItemText(
    field: IFieldEnumeration,
    key: string,
    translate: (text: string) => string,
    options: { translateSymbol?: boolean } = {},
): string {
    const item = enumerationItem(field, key);
    const label = translate(item?.label ?? key);
    const rawSymbol = item?.symbol ?? field.itemsMeta?.[key]?.symbol;
    const symbol = options.translateSymbol && typeof rawSymbol === 'string' && rawSymbol.length > 0 ? translate(rawSymbol) : rawSymbol;
    if (typeof symbol !== 'string' || symbol.length === 0 || symbol === label) {
        return label;
    }
    const isEmoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(symbol);
    return isEmoji ? `${symbol} ${label}` : `${label} (${symbol})`;
}
