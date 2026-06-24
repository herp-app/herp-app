import type { ComponentType } from 'react';
import DesignerSaveSmoke from './DesignerSaveSmoke';
import LayoutDesignerCase from './LayoutDesignerCase';
import ElementPlacerCase from './ElementPlacerCase';
import InputWidgetConfiguratorCase from './InputWidgetConfiguratorCase';
import DisplayWidgetConfiguratorCase from './DisplayWidgetConfiguratorCase';
import FieldEditCase from './FieldEditCase';
import FormDesignerCase from './FormDesignerCase';

export interface DesignerTestCase {
    id: string;
    label: string;
    Component: ComponentType;
}

/**
 * Registry of test cases mounted from AdminSection. One entry per phase.
 * Each case is a self-contained component: fetches its own real data via
 * useConfiguration, wraps the unit under test in <DesignerSave dryRun>,
 * and routes Save to console.log.
 */
export const DESIGNER_TEST_CASES: DesignerTestCase[] = [
    { id: 'designerSaveSmoke', label: 'Phase 1 — DesignerSave smoke', Component: DesignerSaveSmoke },
    { id: 'layoutDesigner', label: 'Phase 2 — LayoutDesigner', Component: LayoutDesignerCase },
    { id: 'elementPlacer', label: 'Phase 3 — LayoutDesigner + ElementPlacer', Component: ElementPlacerCase },
    { id: 'inputWidgetConfigurator', label: 'Phase 4a — InputWidgetConfigurator', Component: InputWidgetConfiguratorCase },
    { id: 'displayWidgetConfigurator', label: 'Phase 4b — DisplayWidgetConfigurator', Component: DisplayWidgetConfiguratorCase },
    { id: 'fieldEdit', label: 'Phase 4c — FieldEdit', Component: FieldEditCase },
    { id: 'formDesigner', label: 'Phase F1 — FormDesigner skeleton', Component: FormDesignerCase },
];
