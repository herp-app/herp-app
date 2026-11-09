import type { IFieldEnumeration } from 'herp-types';
import { enumerationItem } from 'herp-types';
import { Icon } from 'herp-ui';
import type { CSSProperties, ReactNode } from 'react';
import styles from './EnumerationItemMarker.module.css';

/**
 * @file The marker of an enumeration item in selection lists: its icon when it has one, else a dot in
 * its colour (an accent key, a semantic name or an older hex value), else nothing.
 */

/** Semantic names map onto accent keys, as the herp-ui Chip maps them. */
const SEMANTIC: Readonly<Record<string, string>> = { error: 'red', warning: 'amber', success: 'green', info: 'primary' };

/** The CSS colour of an item colour: the fill of its accent, or the value itself (hex). */
export function enumerationColorValue(color: string): string {
    if (color.startsWith('#')) return color;
    return `var(--herp-color-accent-${SEMANTIC[color] ?? color}-fill)`;
}

/** The marker node of `key` in `field`, or undefined when its item has neither icon nor colour. */
export function enumerationItemMarker(field: IFieldEnumeration, key: string): ReactNode | undefined {
    const item = enumerationItem(field, key);
    const icon = typeof item?.icon === 'string' && item.icon !== '' ? item.icon : undefined;
    const color = typeof item?.color === 'string' && item.color !== '' ? item.color : undefined;
    if (icon) {
        return <span className={styles.icon} style={color ? { color: enumerationColorValue(color) } : undefined}><Icon name={icon} size="md" /></span>;
    }
    if (color) {
        return <span className={styles.dot} style={{ '--marker-color': enumerationColorValue(color) } as CSSProperties} aria-hidden="true" />;
    }
    return undefined;
}
