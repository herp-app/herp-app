import type { ComponentType } from 'react';
import DesignerSaveSmoke from './DesignerSaveSmoke';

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
];
