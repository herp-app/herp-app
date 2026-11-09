import type { IFieldEnumeration } from 'herp-types';
import { enumerationItem } from 'herp-types';
import { Icon, StatusChip } from 'herp-ui';
import { enumerationItemText } from '../../enumerationItemText';

/**
 * @file One enumeration value as a herp-ui StatusChip: its label (with list symbol), filled in the
 * colour of its item (an accent key; older hex values still render) and with the item's icon before
 * the label. A value without a colour shows the neutral chip. Shared by the "Tags" and "Tag" displays.
 */

interface EnumerationChipProps {
    field: IFieldEnumeration;
    itemKey: string;
    translate: (text: string) => string;
}

/** The colour of an item, also from `itemsMeta` of a list-fed field. */
export function enumerationItemColor(field: IFieldEnumeration, key: string): string | undefined {
    const color = enumerationItem(field, key)?.color ?? field.itemsMeta?.[key]?.color;
    return typeof color === 'string' && color !== '' ? color : undefined;
}

export function EnumerationChip({ field, itemKey, translate }: EnumerationChipProps) {
    const icon = enumerationItem(field, itemKey)?.icon;
    return <StatusChip
        label={enumerationItemText(field, itemKey, translate)}
        color={enumerationItemColor(field, itemKey) ?? 'default'}
        icon={typeof icon === 'string' && icon !== '' ? <Icon name={icon} size="sm" /> : undefined}
    />;
}

export default EnumerationChip;
