# Script Studio 0.2.58

## Objects and libraries

An object gives a Home Assistant entity a stable alias. In **Objects**, select an entity by name or ID and assign an alias such as `Kitchen_Temperature`. You can change the entity later while keeping the alias. Renaming the alias updates trigger configuration and recognized literal references. Dynamic references may need updating by hand.

Use tags to group objects. Click a tag to see its current members. **Show entities** reveals entity IDs and copy buttons. The object table shows current and previous values and both timestamps. **Last updated** can change when only attributes change. **Last changed** is the last state value change. Click a writable value to toggle a boolean or edit a number, text, or option. Select **Read-only** to prevent writes through Script Studio.

Create reusable modules in **Libraries**. Give the library a name and version. Import exports by the library name.

```js
// Library name: climate
export const isTooWarm = value => typeof value === 'number' && value > 26;
```

## Scripts and triggers

Use **?** on the right of a hook editor to see when that hook runs, what data it receives, and a short example.

Open **Scripts → Manage categories** to create categories before assigning scripts, rename them, or delete them. Renaming updates assigned scripts. Deleting a category leaves its scripts uncategorized.

Create a script, choose a category, and open **Triggers and execution**. Use aliases or tags for state events. Select **Run onEvent only for valid values** to skip unavailable, unknown, uninitialized, and incompatible states. Enable the script from its editor or the table. Changes to code and trigger configuration are saved with **Save**.

- `onInit` runs on activation, including eligible restarts and configuration changes.
- `onEvent` runs on matching Home Assistant state events. An object matched by both alias and tag produces one invocation.
- `onCommand` handles a command targeted at the script ID.
- `onSchedule` supports multiple time rules with a time zone and either a one-time date or selected weekdays. Without a date or weekdays, the rule runs daily. The scheduler runs while the script and add-on are active.
- `onCyclical` runs at the interval specified in seconds.
- `onExit` runs when the script is disabled, reconfigured, or stopped cleanly.
- `onError` receives `error.message` and `error.hook` after a failed or timed-out invocation.

Each hook is a JavaScript module. Use modern syntax, imports, and top-level `await`. The editor supports formatting, linting, and autocomplete for the API, object aliases, tags, library names, and Companion notification targets.

```js
// onEvent
import { isTooWarm } from 'climate';

const value = event.getValue();
ctx.lastReadingAt = event.getTimestamp();
log(event.getAlias(), event.getPreviousValue(), value);
if (isTooWarm(value)) alert('The kitchen is above 26 °C');
```

### Traffic and overlapping invocations

Set separate throttles for `onEvent` and `onCommand`. Choose whether to queue overlapping invocations, skip new ones, or keep the latest pending invocation. The timeout defaults to 30 seconds. Use 0 for no timeout. An invocation that times out keeps the last committed `ctx` and `storage`. Changes already sent to Home Assistant can still take effect.

Writes and mobile notifications use a shared command queue. Adjust its spacing and capacity under **Console**. Set per-script limits per invocation and per minute, with the option to reject or skip excess commands.

When a command is sent, the **Objects** table shows its target under **Expected value**, alongside the current Home Assistant reading. During this window, `object.get(alias).getValue()` returns the expected value. A new command to the same entity replaces the target and restarts the timer. Set the duration for future commands under **Settings → Home Assistant command queue** (2000 ms by default, 0 disables it).

## Object, history, and event APIs

```js
const sensor = object.get('Kitchen_Temperature');
log(sensor.getAlias(), sensor.getEntityId(), sensor.getValue());
log(sensor.getPreviousValue(), sensor.getLastUpdated(), sensor.getLastChanged());
log(sensor.isValueValid(), sensor.getValueStatus(), sensor.getValueConstraints());

const climateObjects = object.getByTags(['climate', 'indoor'], {match: 'all'});
const triggerAliases = object.getTriggerAliases();
const series = await history.get(Object.keys(climateObjects), {
  from: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  to: new Date().toISOString(),
});

await object.get('Kitchen_Fan').setValue(true);
```

State reads use the add-on's synchronized cache. `history.get(alias, {from, to})` returns an array, and passing an array of aliases returns an object keyed by alias. History depends on the current entity mapping and what Home Assistant Recorder retained. `object.getByTags()` accepts a single tag or a list. `getValueConstraints()` exposes available limits, increments, and predefined options. `log(sensor)` prints an object snapshot with its alias, current value, and status.

In `onEvent`, use `event.getAlias()`, `getTag()`, `getTags()`, `getTimestamp()`, `getValue()`, `getPreviousValue()`, `getValueStatus()`, and `isValueValid()`. In `onCommand`, use `event.getCommand()` and `event.getPayload()`.

## Tests, memory, and observability

Save the hook before running a **Manual test**. Select a hook and enter event or command data where applicable. Manual tests preview writes and notifications. The **Console** runs code in a selected script's scope and can send real writes. Its expandable memory panels show `ctx` for the current script and `storage` shared by all scripts. Both are persisted as JSON. You can clear either from the console.

Use `log(...values)` for diagnostics and `alert(...values)` for entries in **Logs and alerts**. **Invocations** shows execution counts, durations, errors, and timeouts. Filter by script or triggering entity and reset the selected statistics. Engine timing, cache limits, and worker controls are under **Console**.

**Commands sent** counts Home Assistant commands dispatched during each invocation, including entity writes, toggles, and notifications. **With commands** counts invocations that dispatched at least one command. A dash indicates missing data in older entries, and ≥ indicates partial totals.

## Recovery and lifecycle

Set a stabilization delay under **Console** so Home Assistant can restore entity states before scripts resume. An optional Uptime entity helps identify a Home Assistant restart. In `onInit`, use the lifecycle API to decide whether to continue from saved state or recompute it.

```js
const reason = lifecycle.getReason();
const inactiveMs = lifecycle.getInactiveMs();
log(reason, inactiveMs, lifecycle.getLastActiveAt(), lifecycle.getLastRunAt());

if (inactiveMs == null || inactiveMs > 5 * 60 * 1000) {
  ctx.baseline = object.get('Kitchen_Temperature').getValue();
}
```

Reasons include `first_start`, `script_updated`, `script_enabled`, `script_restart`, `app_restart`, `home_assistant_restart`, `home_assistant_reconnect`, and `manual_test`. Use `lifecycle.getInfo()` for the full snapshot.

## Dashboard commands

Copy the script ID from **Triggers and execution**. Fire the following event from a Home Assistant automation or a Home Assistant script attached to a dashboard button. Replace the example script ID with yours.

```yaml
event: script_studio_command
event_data:
  script_id: s_REPLACE_WITH_SCRIPT_ID
  command: refresh
  payload:
    mode: quick
```

## HTTP requests from scripts

Use `await fetch(url, options)` in a script, library, or the **Console**. Use an HTTP or HTTPS address reachable from the Script Studio add-on.

```js
const response = await fetch('http://lan-server:8080/api/reading');
if (!response.ok) throw new Error('HTTP ' + response.status);
log(await response.json());
```

To send JSON, pass `method`, `headers`, and `body`.

```js
const response = await fetch('http://lan-server:8080/api/commands', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ command: 'refresh', mode: 'quick' }),
});
if (!response.ok) throw new Error('HTTP ' + response.status);
```

The response provides `ok`, `status`, `headers`, `text()`, and `json()`. Pass any credentials required by the server in the request headers. Each script invocation can make up to 20 requests. Each request has an 8-second timeout and a 1 MiB limit on each body. A manual test logs a preview and returns an empty HTTP 204 response. The **Console** sends real requests.

## Mobile notifications

Type the first argument in quotes to see available `notify.mobile_app_*` targets from Home Assistant.

```js
await notify.mobile('notify.mobile_app_my_phone', {
  title: 'Kitchen',
  message: 'The temperature dropped below 18 °C.',
  ttl: 60,
  priority: 'high',
  channel: 'Temperature',
  vibration: 'double',
});
```

`message` is required. `ttl` is in seconds, and `priority` is `normal` or `high`. Vibration accepts `none`, `short`, `double`, `long`, or an array of pause and vibration durations in milliseconds. Vibration depends on the Android notification channel and device settings. Existing Android channels can retain their original pattern.

## Interface language

Open **Settings → Interface language** to choose English, Polish, German, or Spanish. **Follow Home Assistant** uses the language of the surrounding Home Assistant interface when it is available and supported. English is the fallback. Your manual selection is saved in the current browser.

## Built-in libraries

Open **Libraries → Built-in libraries** to read each module’s description and copy its import. Add instructions, examples, or a contract in the **Library description or instructions** field of your own libraries.

### Motion and presence

- `evaluatePresence(sensors, {holdMs, now})` accepts an array of `object.get()` handles or a map from `object.getByTags()`. It returns `{occupied, active, unknown, holdingUntil}`. Occupancy is `null` if readings are missing and no sensor confirms presence. `holdMs` keeps presence active after a sensor falls from `true` to `false`. `holdingUntil` is an epoch timestamp in milliseconds. Run a periodic check with `onCyclical` if the script should detect expiry between events.
- `summarizeMotion(samples, {from, to})` accepts samples from `history.get()`. It returns `{activeMs, inactiveMs, unknownMs, activations}`. The interval includes `from` and excludes `to`. Activations count known `false → true` transitions. Missing and unavailable periods count toward `unknownMs`.

```js
import { evaluatePresence } from 'studio:presence';

const { occupied } = evaluatePresence(object.getByTags('motion'), { holdMs: 90_000 });
if (occupied !== null) log('Occupied', occupied);
```

### State aggregation and comparisons

`studio:states` exports `summarize`, `anyOn`, `allOn`, `atLeast`, and `compare`. The first four accept an array of values or a map of object handles. `summarize` returns `{on, off, unknown, total}`. `anyOn` and `atLeast` return `null` if missing values can change the answer. `allOn` additionally returns `null` for an empty input. `compare(previous, current)` returns `turned_on`, `turned_off`, `increased`, `decreased`, `changed`, `unchanged`, or `unknown`.

### P, PI, and PID controllers

`studio:control` exports `p(options)`, `pi(options)`, and `pid(options)`. Each returns `{output, state}`. Provide `setpoint`, `measurement`, and `kp`. PI uses `ki`, and PID uses `ki` and `kd`. Provide a positive `dt` in seconds when integral or derivative gain is nonzero. Use the measured elapsed time with variable intervals. Save `state` in `ctx` to retain the integral and previous measurement. Start with empty `state` to reset the controller.

`min` and `max` limit output and prevent further integral buildup at saturation. Optional `bias` adds a constant offset. The derivative follows the change in measurement and starts at zero. Set gains and output limits for the controlled device.

```js
import { pid } from 'studio:control';

// Example for an onCyclical interval of 10 seconds.
const temperature = object.get('Room_Temperature');
if (temperature.isValueValid()) {
  const { output, state } = pid({
    setpoint: 22, measurement: temperature.getValue(),
    kp: 12, ki: 0.05, kd: 2, dt: 10,
    min: 0, max: 100, state: ctx.controller,
  });
  ctx.controller = state;
  await object.get('Heating_Power').setValue(output);
}
```

### Sun and surface exposure

`solarPosition(point, at)` returns geometric `{elevation, azimuth}` in degrees. Elevation is positive above the horizon. Azimuth runs clockwise from true north and can be `null` at the zenith. Pass a `Date`, epoch milliseconds, or an ISO 8601 timestamp with a timezone. The default is now.

`solarEvents(point, "YYYY-MM-DD")` returns sunrise, solar noon, sunset, and civil, nautical, and astronomical twilight for the local solar day. Results are UTC ISO timestamps and may fall on a neighboring UTC date. An absent crossing is `null`. The `daylight` field indicates `crosses_horizon`, `polar_day`, or `polar_night`.

`sunIncidence(position, {azimuth, tilt})` returns a geometric exposure factor from 0 to 1. Tilt of `0` is horizontal and `90` is vertical. The default is a south-facing vertical surface. Use these approximate calculations for lights and shades. Terrain, weather, and local atmospheric refraction can affect observed times.

```js
import { solarPosition, solarEvents, sunIncidence } from 'studio:solar';

const home = { lat: 52.23, lon: 21.01 };
const position = solarPosition(home, new Date());
log(solarEvents(home, '2026-06-21').civil.dusk);
log(sunIncidence(position, { azimuth: 270, tilt: 90 }));
```

### Coordinates and zones

`studio:geo` accepts points in degrees as `{lat, lon}`, `{lat, lng}`, or `{latitude, longitude}`. `coordinates(point)` returns a normalized `{latitude, longitude}` pair. `distanceMeters(a, b)` returns the spherical surface distance in meters. `initialBearing(a, b)` returns the initial bearing from true north or `null` where it is undefined. `withinRadius(point, center, meters)` includes the boundary.

```js
import { distanceMeters, withinRadius } from 'studio:geo';

const home = { lat: 52.23, lon: 21.01 };
const position = { latitude: 52.231, longitude: 21.012 };
log(distanceMeters(position, home), withinRadius(position, home, 200));
```

### Time and time windows

`studio:time` accepts instants as a `Date`, epoch milliseconds, or an ISO 8601 timestamp with a timezone offset, such as `2026-11-30T23:00:00+01:00`.

- `epochMs(at)` converts an instant to epoch milliseconds.
- `durationMs({days, hours, minutes, seconds, milliseconds})` converts supplied units to milliseconds. A day is 24 hours.
- `elapsedMs(since, now)` returns the difference in milliseconds or `null` when `since` is missing. The default end is now.
- `addTime(at, duration)` adds a duration and returns an ISO timestamp in UTC. Adding 24 hours across a daylight saving transition can change the next day's wall-clock hour.
- `localTime(at, timeZone)` returns `{date, time, weekday}`. Monday is 1 and Sunday is 7. The default time zone is UTC.
- `inTimeWindow(start, end, {at, timeZone, weekdays})` checks a local `HH:mm` interval. The default time zone is UTC. The start is inclusive and the end is exclusive. Equal boundaries describe an empty interval. An overnight window belongs to the day it starts. An empty weekday list means every day.

```js
import { inTimeWindow } from 'studio:time';

if (inTimeWindow('22:00', '06:00', {
  timeZone: 'Europe/Warsaw', weekdays: [1, 2, 3, 4, 5],
})) {
  log('Night hours');
}
```

## Boolean alias inversion

Enable **Invert boolean value** in the object editor to swap `true` and `false` for that alias. It applies to the table, current and previous values, history, `onEvent`, and writes. Writing `true` through an inverted alias sends an off command to the entity. Other aliases can use their own settings even if they point to the same entity. Unknown, unavailable, uninitialized, and invalid readings retain their prior value representation and status. Automatic type still interprets non-boolean readings as before.

## Manage tags

Use **Tag notes** to describe what a tag is for. Notes are shared across all its aliases and included in backups.

Click a tag or open **Objects → Manage tags** to see its current members. Search and select additional aliases, then choose **Assign selected aliases**. The other tags on each object are retained.

## Backup and restore

Open **Settings → Backup** to download a JSON file. It contains objects, scripts, libraries and their descriptions, `ctx`, `storage`, and engine, command queue, and recovery settings. Logs, statistics, entity history, and the browser language setting are excluded. The size limit is 32 MiB.

Select a backup file, check its item counts, and choose **Restore backup**. After confirmation, its contents replace the current configuration and memory. Scripts are disabled by default. The enable option restores the enabled flags from the backup. Those scripts receive the `backup_restored` reason in `onInit`.

## RGB lighting

Select **RGB (light)** in the object editor and bind it to a `light.*` entity. With **Read and write** access, click the current value in the object table to control power, color, brightness, color temperature, effects, transitions, and flash according to the lamp's reported capabilities.

`getValue()` returns an object with `on` and available Home Assistant attributes, such as `rgb_color`, `brightness` (0–255), `color_mode`, `color_temp_kelvin`, and `effect`. Unavailable readings return `null`. Previous values and history use the same shape. History includes attributes retained by Recorder. `getLightCapabilities()` reports modes, effects, temperature limits, and brightness, flash, and transition support.

```js
const lamp = object.get('Living_Room_RGB');
log(lamp.getValue(), lamp.getLightCapabilities());
await lamp.setValue({ rgb_color: [255, 80, 25], brightness_pct: 40, transition: 2 });
await lamp.setValue({ on: false, transition: 3 });
```

`setValue()` also accepts `true`, `false`, an RGB array, `#RRGGBB`, or `{toggle: true}`. The command object accepts one of `rgb_color`, `rgbw_color`, `rgbww_color`, `hs_color`, `xy_color`, `color_name`, `color_temp_kelvin`, or `white`, plus brightness, brightness step, profile, effect, transition, and flash options supported by the standard `light` actions. Writes use the shared command queue.

## Pause and write to an alias

```js
if (event.isValueValid() && event.getValue()) {
  await pause(2000);
  await object.setValue(event.getAlias(), false);
}
```

`pause(ms)` waits for the requested number of milliseconds and counts toward the invocation timeout. `object.setValue(alias, value)` is shorthand for `object.get(alias).setValue(value)` and uses the same access checks and command queue limits.

**Show diagnostics** opens a list of errors and warnings with line numbers. Select an entry and press Enter to jump to its location. Use top-level `return` in a hook or the console to finish early. Hooks using it can import libraries. Put exports in a library.

In `onEvent`, you can also call `await event.setObjectValue(false)` or `await event.inverseObjectValue()`. Outside an event, use `await object.get(alias).inverseValue()`. The first writes to the event's alias. The second toggles the current boolean value or RGB power state. The toggle reads the cache when the command reaches the queue. Both methods require an alias and write access. Attempting to toggle an unknown or unavailable state fails without sending a command.

Automatic hooks wait for `onInit` to finish successfully. If initialization fails, `onError` can handle the error and automatic triggers stay paused. Restart the script or change its code to retry. A manual test of another hook first runs `onInit` in the same isolated test memory.

## Object notes and write locks

Use **Notes** in the object editor for descriptions or maintenance details. Enable **Block writes to entity** and save to block commands from Script Studio through every alias of that entity. Reads, events, and history remain available. The lock applies to table controls, the console, scripts, and commands still queued when the lock is saved. Commands already sent to Home Assistant can still take effect. Backups retain notes and locks.

Use **Alias description** to summarize what the alias means. Descriptions appear in the object table and are searchable.
