// Which store actions run where. Shared by the server (which refuses what is not allowed) and the browser (which sends what the server owns).

/** Held in the browser only: screen state, toasts, the phone's own switches and its sign-in. Never run on the server. */
export const LOCAL_ONLY = new Set([
  'setRole', 'togglePhone', 'notify', 'dismissToast', 'setDemoResult', 'resetDemoResults', 'reset', 'setDemoDate',
  'driverLogin', 'driverLogout', 'driverSignedIn', 'setOnline', 'armMidSyncLoss',
])

/** Phone actions: they need a driver session and act as that driver. */
export const DRIVER_ACTIONS = new Set([
  'driverStartTrip', 'driverDeliverStop', 'driverCloseTrip', 'driverMarkAttendance', 'driverTryReorder', 'driverAddExpense', 'driverLoading',
  'syncNow', 'forceConflict', 'retryDuplicate',
])

/** Phone actions that only save an event on the device. While the phone is offline they stay on the device and are not sent. */
export const DEVICE_ACTIONS = new Set(['driverStartTrip', 'driverDeliverStop', 'driverCloseTrip', 'driverMarkAttendance', 'driverAddExpense', 'driverLoading', 'retryDuplicate'])

/** A phone action the rules refuse on the device, but which the server must still see: the blocked attempt is itself audited (BR-04). */
export const SEND_WHEN_REFUSED = new Set(['driverTryReorder'])

/** Demo scenario controls: the server refuses them unless DEMO_MODE=1. */
export const DEMO_ONLY = new Set(['forceConflict', 'retryDuplicate', 'setErpFail', 'advanceClock', 'loadAnomalySamples'])

/** Only a system administrator may run these (they change the clock for everyone). */
export const ADMIN_ONLY = new Set(['advanceClock'])
