// Imported first in app/_layout.tsx. Android can start the app with no screen at all just to
// run the background report (NX-604), so the task must be defined as the app loads.
import { definePlacesTask } from '@/lib/places/geofence';

import { defineReportTask } from './reportTask';

defineReportTask();
definePlacesTask();
