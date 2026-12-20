import { registerRootComponent } from 'expo';

import App from './App';
import { defineReportTask } from './src/background';

// NX-604: the background task must be defined when the app starts, outside any screen.
defineReportTask();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
