import type { ILayoutElement, ILayoutRegion, PageAreaKind } from "../ILayout.js";

/**
 * @file The single rule for layout page areas (S1): a `pageArea` element may only sit directly in
 * the layout root, and each area kind at most once. Used by the api's layout validation and by
 * the designer's drop guard; also the generic child-region walker of a layout element.
 */

type PathSegment = string | number;

/** A page area that breaks the rule, with its yml-shaped path
 *  (e.g. `["root","elements",2,"tabs","props","tabs",0,"region","elements",1]`). */
export type PageAreaViolation = {
    path: Array<PathSegment>;
    id: string;
    area: PageAreaKind;
    reason: "nested" | "duplicate";
};

/** The child regions of one element with their path segments relative to the element. */
function childRegionEntries(element: ILayoutElement): Array<[Array<PathSegment>, ILayoutRegion]> {
    if ("region" in element) return element.region ? [[["region"], element.region]] : [];
    if ("tabs" in element) {
        const tabs = element.tabs?.props?.tabs ?? [];
        return tabs.flatMap((tab, index): Array<[Array<PathSegment>, ILayoutRegion]> =>
            tab?.region ? [[["tabs", "props", "tabs", index, "region"], tab.region]] : []);
    }
    const single = (key: string, region: ILayoutRegion | undefined): Array<[Array<PathSegment>, ILayoutRegion]> =>
        region ? [[[key, "props", "region"], region]] : [];
    if ("collapse" in element) return single("collapse", element.collapse?.props?.region);
    if ("fieldset" in element) return single("fieldset", element.fieldset?.props?.region);
    if ("wrapper" in element) return single("wrapper", element.wrapper?.props?.region);
    if ("fixToTop" in element) return single("fixToTop", element.fixToTop?.props?.region);
    if ("pageArea" in element) return single("pageArea", element.pageArea?.props?.region);
    return [];
}

/** The regions directly nested in an element: `region` itself, every tab's region, and
 *  `props.region` of collapse, fieldset, wrapper, fixToTop and pageArea. */
export function layoutChildRegions(element: ILayoutElement): ILayoutRegion[] {
    return childRegionEntries(element).map(([, region]) => region);
}

interface PageAreaHit {
    path: Array<PathSegment>;
    id: string;
    area: PageAreaKind;
    atRoot: boolean;
}

function collectPageAreas(region: ILayoutRegion, path: Array<PathSegment>, atRoot: boolean, hits: PageAreaHit[]): void {
    (region?.elements ?? []).forEach((element, index) => {
        if (!element || typeof element !== "object") return;
        const elementPath = [...path, "elements", index];
        if ("pageArea" in element && element.pageArea) {
            hits.push({ path: elementPath, id: element.pageArea.id, area: element.pageArea.props?.area, atRoot });
        }
        for (const [segments, child] of childRegionEntries(element)) {
            collectPageAreas(child, [...elementPath, ...segments], false, hits);
        }
    });
}

/** Every page area of a layout root that is nested below the root or repeats an area kind
 *  already used at the root, in document order. */
export function pageAreaViolations(root: ILayoutRegion): PageAreaViolation[] {
    const hits: PageAreaHit[] = [];
    collectPageAreas(root, ["root"], true, hits);
    const seen = new Set<PageAreaKind>();
    const violations: PageAreaViolation[] = [];
    for (const hit of hits) {
        if (!hit.atRoot) {
            violations.push({ path: hit.path, id: hit.id, area: hit.area, reason: "nested" });
        } else if (seen.has(hit.area)) {
            violations.push({ path: hit.path, id: hit.id, area: hit.area, reason: "duplicate" });
        } else {
            seen.add(hit.area);
        }
    }
    return violations;
}

/** Whether a page area of `area` may be dropped: only directly into the root, and only when no
 *  other page area of that kind exists in the layout (`ignoreId` skips the one being moved). */
export function canPlacePageArea(root: ILayoutRegion, area: PageAreaKind, toParentIsRoot: boolean, ignoreId?: string): boolean {
    if (!toParentIsRoot) return false;
    const hits: PageAreaHit[] = [];
    collectPageAreas(root, ["root"], true, hits);
    return !hits.some((hit) => hit.area === area && hit.id !== ignoreId);
}
