import { StandaloneElementPalette } from '../_shared/layout/standaloneElements';
import palette from '../_shared/palette/PaletteLists.module.css';

/**
 * @file Left-rail palette of the DashboardDesigner with the standalone layout
 * elements (herp-ui, handover 10.10).
 */

/**
 * Left-rail palette for the DashboardDesigner. Dashboards host only the
 * standalone layout elements (text / display / view / timeline). There are no
 * entity fields and, for now, no embedded layouts. The element list lives in
 * standaloneElements.tsx.
 */
export function DashboardElementsPalette() {
    return (
        <div className={palette.root}>
            <div className={`${palette.scroll} ${palette.scrollPadded}`}>
                <StandaloneElementPalette />
            </div>
        </div>
    );
}
