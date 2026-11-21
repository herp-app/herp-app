import type { IFieldEnumeration } from 'herp-types';
import { enumerationItem } from 'herp-types';
import { Icon } from 'herp-ui';
import type { CSSProperties, ReactNode } from 'react';
import { cssColorOf } from '../../utils/colorValue';
import styles from './EnumerationItemMarker.module.css';

/**
 * @file The marker of an enumeration item in selection lists: its icon when it has one, else a dot in
 * its colour (through `cssColorOf`: a herp-ui colour, a semantic name or a hex), else nothing. A
 * colour that is no colour counts as none.
 */

/** The marker node of `key` in `field`, or undefined when its item has neither icon nor colour. */
export function enumerationItemMarker(field: IFieldEnumeration, key: string): ReactNode | undefined {
    const item = enumerationItem(field, key);
    const icon = typeof item?.icon === 'string' && item.icon !== '' ? item.icon : undefined;
    const color = cssColorOf(item?.color);
    if (icon) {
        return <span className={styles.icon} style={color ? { color } : undefined}><Icon name={icon} size="md" /></span>;
    }
    if (color) {
        return <span className={styles.dot} style={{ '--marker-color': color } as CSSProperties} aria-hidden="true" />;
    }
    return undefined;
}
