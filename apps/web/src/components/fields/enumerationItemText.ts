import type { IFieldEnumeration } from 'herp-types';

/**
 * Label text for one enumeration item, including its list symbol when present
 * (itemsMeta comes from `options.itemsSource` lists). Short symbols — emoji
 * flags, unit signs like m² — read as a prefix ("🇩🇪 Germany"); long ones
 * (e.g. a language's endonym "Deutsch") as a suffix ("German (Deutsch)").
 */
export function enumerationItemText(field: IFieldEnumeration, key: string, translate: (text: string) => string): string {
    const label = translate(field.items?.[key] ?? key);
    const symbol = field.itemsMeta?.[key]?.symbol;
    if (typeof symbol !== 'string' || symbol.length === 0 || symbol === label) {
        return label;
    }
    return [...symbol].length <= 3 ? `${symbol} ${label}` : `${label} (${symbol})`;
}
