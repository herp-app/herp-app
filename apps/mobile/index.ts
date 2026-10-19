import { registerRootComponent } from 'expo';

import App from './App';

/**
 * @file Expo entry point: registers App as the root component.
 */

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
