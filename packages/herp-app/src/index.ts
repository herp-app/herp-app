import HerpApp, { CONFIGURATION_FILE } from "./HerpApp.js";
import type { IAppConfiguration, IHerpAppOptions } from "./HerpAppOptions.js";
import HerpAppConfiguration from "./runtime/HerpAppConfiguration.js";
import HerpAppInstance, { type SettingsChangedHandler } from "./runtime/HerpAppInstance.js";
import HerpAppNode from "./runtime/HerpAppNode.js";
import HerpAppAddon from "./addons/HerpAppAddon.js";
import HerpAppUiAddon from "./addons/HerpAppUiAddon.js";
import type { UserTokenSource } from "./core/userConnector.js";
import { AppSettingsError, type AppSettingsErrorReason } from "./core/appSettings.js";
import { sidecarAddress, type ISidecarAddress } from "./core/sidecars.js";
import { createAppTime, type AppTimeSource, type IAppTime, type IAppTimeOptions } from "./core/appTime.js";
import { AppTimeError, type AppTimeErrorReason } from "./core/tenantZones.js";

/**
 * @file The entry of the `herp-app` package.
 * Everything an app imports from "herp-app" is exported here and nowhere else.
 * The default export is the HerpApp class. See README.md in this folder for the layout.
 */

export default HerpApp;
export { CONFIGURATION_FILE };
export { HerpAppConfiguration, HerpAppInstance, HerpAppUiAddon, HerpAppAddon, HerpAppNode };
export { AppSettingsError, sidecarAddress };
export type { IAppConfiguration, IHerpAppOptions };
export type { UserTokenSource, AppSettingsErrorReason, SettingsChangedHandler, ISidecarAddress };
export { AppTimeError, createAppTime };
export type { AppTimeErrorReason, AppTimeSource, IAppTime, IAppTimeOptions };
