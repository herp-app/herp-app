import type { IElementBadgeVariant } from 'herp-types';
import { hasExpressions } from 'herp-expressions';
import { Icon, StatusChip } from 'herp-ui';
import useResolvedText from '../../app/dataContext/useResolvedText';
import HtmlComment from '../../utils/HtmlComment';
import { useT } from '../translation/Translation';
import { chipColorOf } from '../../utils/colorValue';
import styles from './LayoutBadge.module.css';

/**
 * @file Renderer of the `badge` layout element (`{ text, color?, icon?, wrapper? }`): a herp-ui
 * StatusChip, tinted in the author's colour (an accent key, another MUI colour name or a hex value,
 * the chip maps them) with the optional icon, its text resolved through the data context
 * (useResolvedText). When it appears is a layout condition, not badge logic. `wrapper`: `card` frames it
 * in the kit's card look, `plain` gives it its own line, `none` renders the chip alone.
 */

export default function LayoutBadge({ badge }: { badge: IElementBadgeVariant }) {
    const t = useT();
    const wrapper = badge.wrapper ?? 'plain';
    const rawText = badge.text ?? '';

    const resolved = useResolvedText(rawText).text ?? '';

    const chip = (
        <StatusChip
            // Static text is a UI string; a resolved expression is data (e.g. an SKU)
            // and must not be reported as untranslated.
            label={hasExpressions(rawText) ? resolved : t(rawText)}
            color={chipColorOf(badge.color)}
            icon={badge.icon ? <Icon name={badge.icon} size="sm" /> : undefined}
        />
    );
    const marker = <HtmlComment text="ELEMENT: LayoutBadge" />;

    if (wrapper === 'card') {
        return <div className={styles.card}>{marker}{chip}</div>;
    }
    if (wrapper === 'none') {
        return <>{marker}{chip}</>;
    }
    return <div className={styles.plain}>{marker}{chip}</div>;
}
