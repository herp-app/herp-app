import type { ILayoutRegion, ILayoutSidebarRail } from 'herp-types';
import { defaultSidebarRail } from 'herp-types';
import { layoutTreeSlotIds } from 'herp-types/utils';

/**
 * @file The sidebar rail of an own layout a designer forks from a template: the template's sections
 * (or the default activity section), switched on for record pages (forms, displays) and off for
 * every other host (dashboards). A section whose id is taken by a slot of the forked tree is left
 * out, so the new layout never breaks the rail's rule.
 */
export function forkSidebarRail(
    template: ILayoutSidebarRail | undefined | null,
    root: ILayoutRegion | undefined,
    enabled: boolean,
): ILayoutSidebarRail {
    const source = template?.sections && template.sections.length > 0 ? template : defaultSidebarRail();
    const treeSlots = new Set(layoutTreeSlotIds(root));
    return {
        enabled,
        sections: (source.sections ?? []).filter((section) => !treeSlots.has(section.id)).map((section) => ({ ...section })),
    };
}
