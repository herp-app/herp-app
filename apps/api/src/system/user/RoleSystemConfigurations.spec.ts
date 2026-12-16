import type { ILayout, ILayoutElement, ILayoutRegion } from "herp-types";
import TestSetup from "../../../test/TestSetup.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import LayoutSchema from "../layout/LayoutSchema.js";

/**
 * @file Pins the layout of the role form (RoleSystemConfigurations). Title and type sit in the
 * key-facts strip at the top, the permission matrix gets the full width in a card of its own below.
 * Before, all three fields shared the middle column of the three column layout, a third of the
 * width, which squeezed the matrix.
 */

const ROLE_FORM = "Form.613609587a680f7d55961f4a";
const ROLE_LAYOUT = "Layout.6b2247648ff8d6356320922e";
const TITLE_FIELD = "Field__string.607426500daaf61235640a0f";
const TYPE_FIELD = "Field__enumeration.60743fbd64251812b45b2a4c";
const PERMISSIONS_FIELD = "Field__multiple.60743fc177865212c18c9e66";

/** The part of a form configuration that places its fields. */
interface IFormLayouts {
    layouts: Array<{ layout: string; slots: Array<{ slotId?: string; element: { field?: { fieldReference?: string } } }> }>;
}

function roleForm(): IFormLayouts | undefined {
    return SystemConfigurationService.getInstance().getConfigurationsByType("form")
        .find((entry) => entry.configuration._hid === ROLE_FORM)?.configuration as unknown as IFormLayouts | undefined;
}

function slotOf(fieldHid: string): string | undefined {
    return roleForm()?.layouts[0].slots.find((slot) => slot.element.field?.fieldReference === fieldHid)?.slotId;
}

/** The ids of the elements on the way from the root region down to the slot, outermost first. */
function pathToSlot(region: ILayoutRegion, slotId: string): string[] | undefined {
    for (const element of region.elements as ILayoutElement[]) {
        if ("slot" in element && element.slot.id === slotId) { return [region.id]; }
        const inner = "wrapper" in element ? element.wrapper.props.region
            : "fieldset" in element ? element.fieldset.props.region
                : "region" in element ? element.region
                    : undefined;
        if (!inner) { continue; }
        const path = pathToSlot(inner, slotId);
        const owner = "wrapper" in element ? element.wrapper.id : "fieldset" in element ? element.fieldset.id : undefined;
        if (path) { return [region.id, ...(owner ? [owner] : []), ...path]; }
    }
    return undefined;
}

describe("RoleSystemConfigurations: the role form", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it("uses the role layout", () => {
        expect(roleForm()?.layouts.map((layout) => layout.layout)).toEqual([ROLE_LAYOUT]);
    });

    it("puts title and type into the key-facts strip and the permissions into their own slot", () => {
        expect(slotOf(TITLE_FIELD)).toBe("facts");
        expect(slotOf(TYPE_FIELD)).toBe("facts");
        expect(slotOf(PERMISSIONS_FIELD)).toBe("permissions");
    });

    it("draws the facts as a strip and the permissions as a full width card", () => {
        const configuration = SystemConfigurationService.getInstance().getConfigurationsByType("layout")
            .find((entry) => entry.configuration._hid === ROLE_LAYOUT)?.configuration;
        expect(configuration).toBeDefined();
        // Built through the layout schema like LayoutService does at start: it must pass validation.
        const layout = new LayoutSchema().build(configuration as never).values as unknown as ILayout;
        expect(layout.template).toBe(false);
        expect(pathToSlot(layout.root, "facts")).toEqual(["root", "key-facts", "region-facts"]);
        expect(pathToSlot(layout.root, "permissions")).toEqual(["root", "fieldset-permissions", "region-permissions"]);
        // Nothing beside the permissions: the card is a direct child of the stacked root.
        expect(layout.root.layout).toBe("stack");
    });
});
