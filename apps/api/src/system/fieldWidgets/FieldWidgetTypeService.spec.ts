import * as _ from 'lodash';
import TestSetup from '../../../test/TestSetup.js';
import FieldService from '../fields/FieldService.js';
import FieldWidgetType from './FieldWidgetType.js';
import FieldWidgetTypeService from "./FieldWidgetTypeService.js";
import Widgets from "./widgetTypes.js";

describe("FieldWidgetType Service Tests", () => {

    const numberOfTypes = Widgets.length;

    const test = new TestSetup();

    beforeAll(async () => {
        test.disableSystemConfigurations();
       
        await test.beforeAll();
        await FieldService.getInstance().init();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it('smoke test', () => {
        expect(FieldWidgetTypeService.getInstance()).toBeInstanceOf(FieldWidgetTypeService);
    });

    it("should load all fieldWidgets", async () => {
        const fieldWidgetService = FieldWidgetTypeService.getInstance();
        await fieldWidgetService.init();

        expect(fieldWidgetService.getFieldWidgetTypes().length).toBe(numberOfTypes);
        expect(fieldWidgetService.getFieldWidgetTypes().data[0]).toBeInstanceOf(FieldWidgetType);
    });

    it("should return a specific fieldWidget", async () => {
        const fieldWidgetService = FieldWidgetTypeService.getInstance();
        await fieldWidgetService.init();
        const fieldWidget = fieldWidgetService.getFieldWidgetTypeById("FieldWidgetType.61b9e2a62bc24cb4aa9440e7");
        expect(fieldWidget.name).toBe("multiLine");
    });

    it("should return undefined of a not existing specific fieldWidget", async () => {
        const fieldWidgetService = FieldWidgetTypeService.getInstance();
        await fieldWidgetService.init();
        const fieldWidget = fieldWidgetService.getFieldWidgetTypeById("FieldWidgetType.5e464570b8bb5fe826741c97");
        expect(fieldWidget).toBeUndefined();
    });

    it("should return a paged list", async () => {
        const fieldWidgetService = FieldWidgetTypeService.getInstance();
        await fieldWidgetService.init();
        const result = fieldWidgetService.getFieldWidgetTypes({skip: 1, limit: 1});
        
        expect(result.length).toBe(numberOfTypes);
        expect(result.data).toHaveLength(1);
        expect(result.data[0]).toBeInstanceOf(FieldWidgetType);
    });

}); 