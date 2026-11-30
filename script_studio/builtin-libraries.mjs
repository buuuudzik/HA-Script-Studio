export const builtinLibraries = [
  {
    name: 'studio:presence',
    file: 'presence-library.mjs',
    version: '1.0.0',
    exports: ['evaluatePresence', 'summarizeMotion'],
    description: 'Ruch, podtrzymanie obecności i czas aktywności',
    instructions: 'Instrukcja biblioteki obecności',
    example: `import { evaluatePresence, summarizeMotion } from "studio:presence";

const sensors = object.getByTags("motion");
const { occupied, active, unknown, holdingUntil } =
  evaluatePresence(sensors, { holdMs: 60_000 });
log(occupied, active, unknown, holdingUntil);

const from = new Date(Date.now() - 3_600_000).toISOString();
const to = new Date().toISOString();
const samples = await history.get("Hall_Motion", { from, to });
log(summarizeMotion(samples, { from, to }));`,
  },
  {
    name: 'studio:states',
    file: 'states-library.mjs',
    version: '1.0.0',
    exports: ['summarize', 'anyOn', 'allOn', 'atLeast', 'compare'],
    description: 'Agregacja i porównywanie stanów',
    instructions: 'Instrukcja biblioteki stanów',
    example: `import { summarize, anyOn, allOn, atLeast, compare } from "studio:states";

const sensors = object.getByTags("motion");
log(summarize(sensors)); // { on, off, unknown, total }
log(anyOn(sensors), allOn(sensors), atLeast(sensors, 2));
log(compare(false, true)); // "turned_on"
log(compare(21, 22));       // "increased"`,
  },
  {
    name: 'studio:control',
    file: 'control-library.mjs',
    version: '1.0.0',
    exports: ['p', 'pi', 'pid'],
    description: 'Regulatory P, PI i PID',
    instructions: 'Instrukcja biblioteki regulatorów',
    example: `import { pid } from "studio:control";

// Run from onCyclical every 10 seconds.
const temperature = object.get("Room_Temperature");
if (temperature.isValueValid()) {
  const { output, state } = pid({
    setpoint: 22, measurement: temperature.getValue(),
    kp: 12, ki: 0.05, kd: 2, dt: 10,
    min: 0, max: 100, state: ctx.controller,
  });
  ctx.controller = state;
  await object.get("Heating_Power").setValue(output);
}`,
  },
  {
    name: 'studio:solar',
    file: 'solar-library.mjs',
    version: '1.0.0',
    exports: ['solarPosition', 'solarEvents', 'sunIncidence'],
    description: 'Pozycja słońca, świt i zmierzch',
    instructions: 'Instrukcja biblioteki słonecznej',
    example: `import { solarPosition, solarEvents, sunIncidence } from "studio:solar";

const home = { lat: 52.23, lon: 21.01 };
const sun = solarPosition(home, new Date());
log(sun.elevation, sun.azimuth);
log(solarEvents(home, "2026-06-21"));
log(sunIncidence(sun, { azimuth: 180, tilt: 90 }));`,
  },
  {
    name: 'studio:geo',
    file: 'geo-library.mjs',
    version: '1.0.0',
    exports: ['coordinates', 'distanceMeters', 'initialBearing', 'withinRadius'],
    description: 'Odległość, kierunek i strefy GPS',
    instructions: 'Instrukcja biblioteki geograficznej',
    example: `import { distanceMeters, initialBearing, withinRadius } from "studio:geo";

const home = { lat: 52.23, lon: 21.01 };
const tracker = { latitude: 52.231, longitude: 21.012 };
log(distanceMeters(home, tracker));
log(initialBearing(home, tracker));
log(withinRadius(tracker, home, 200));`,
  },
  {
    name: 'studio:time',
    file: 'time-library.mjs',
    version: '1.0.0',
    exports: ['epochMs', 'durationMs', 'elapsedMs', 'addTime', 'localTime', 'inTimeWindow'],
    description: 'Czas, strefy i przedziały godzin',
    instructions: 'Instrukcja biblioteki czasu',
    example: `import { addTime, durationMs, elapsedMs, inTimeWindow, localTime } from "studio:time";

const timeZone = "Europe/Warsaw";
const now = Date.now();
const lastMotion = object.get("Hall_Motion").getLastChanged();
const age = elapsedMs(lastMotion, now);

log(localTime(now, timeZone));
log(addTime(now, { minutes: 5 }));
log(age !== null && age >= durationMs({ minutes: 10 }));
log(inTimeWindow("22:00", "06:00", { at: now, timeZone, weekdays: [1, 2, 3, 4, 5] }));`,
  },
]
