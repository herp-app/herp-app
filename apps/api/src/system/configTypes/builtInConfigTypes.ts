import type { IConfigTypeDescriptor } from './defineConfigType.js';
import { timelineConfigType } from '../timelines/timeline.configType.js';
import { counterConfigType } from '../counters/counter.configType.js';
import { appInstanceConfigType } from '../apps/model/appInstance.configType.js';
import { appSettingsConfigType } from '../apps/settings/appSettings.configType.js';
import { viewConfigType } from '../views/view.configType.js';
import { menuConfigType } from '../menu/menu.configType.js';
import { layoutEmbeddedConfigType } from '../layout/embedded/layoutEmbedded.configType.js';
import { dashboardConfigType } from '../dashboards/dashboard.configType.js';
import { personaConfigType } from '../personas/persona.configType.js';
import { fieldWidgetConfigType } from '../fieldWidgets/fieldWidget.configType.js';
import { displayConfigType } from '../displays/display.configType.js';
import { formConfigType } from '../forms/form.configType.js';
import { layoutConfigType } from '../layout/layout.configType.js';
import { assetTypeConfigType } from '../assetTypes/assetType.configType.js';
import { fieldWidgetTypeConfigType } from '../fieldWidgets/fieldWidgetType.configType.js';
import { workflowConfigType } from '../workflows/workflow.configType.js';
import { translationConfigType } from '../translations/translation.configType.js';
import { listConfigType } from '../lists/list.configType.js';
import { appConfigType } from '../apps/model/app.configType.js';
import { bundleConfigType } from '../bundles/bundle.configType.js';
import { entityConfigType } from '../entities/entity.configType.js';
import { fieldConfigType } from '../fields/field.configType.js';

/**
 * @file The configuration types registered at startup, one descriptor each, for every row of
 * CONFIG_TYPES: Timeline (step 3, B3a), Counter (Q3, BQ3; it never had a legacy path), AppInstance
 * (B8a, persisted by AppService through the DAO), AppSettings (persisted by AppSettingsService through
 * the DAO; it never had a legacy path either), View, Menu, LayoutEmbedded (loaded by LayoutService with
 * the layouts), Dashboard, Persona, FieldWidget, Display, Form, Layout, AssetType, FieldWidgetType,
 * Workflow, Translation (written through hooks), List (hand-edited, no writer), App (persisted by
 * persistApp through the DAO, cached by the Resolver), Bundle and Entity (both written through hooks),
 * and Field (written through hooks, a prefix family without a schema of its own). SchemaService
 * and the Resolver answer config types from the registry alone, and so does ConfigMigrationAdapter
 * but for the retry detectors of removeEntity and removeField, which no descriptor states; in the
 * other central places the legacy branches of Timeline, View, Menu, LayoutEmbedded, Dashboard,
 * Persona, FieldWidget, Display, Form, Layout, AssetType, FieldWidgetType, Workflow, Translation,
 * List, App, Bundle, Entity and Field stay as fallbacks. Not all of them are unused: the capture
 * steps of bundle, entity and field still run.
 * Pure: imports only the descriptor files, which reach schemas and services lazily.
 */

export const BUILT_IN_CONFIG_TYPES: ReadonlyArray<IConfigTypeDescriptor> = [
    timelineConfigType, counterConfigType, appInstanceConfigType, appSettingsConfigType, viewConfigType, menuConfigType,
    layoutEmbeddedConfigType, dashboardConfigType, personaConfigType, fieldWidgetConfigType, displayConfigType, formConfigType,
    layoutConfigType, assetTypeConfigType, fieldWidgetTypeConfigType, workflowConfigType, translationConfigType, listConfigType,
    appConfigType, bundleConfigType, entityConfigType, fieldConfigType,
];
