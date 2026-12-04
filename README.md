# Home Assistant Apps

[Polski](README.pl.md)

## Script Studio

**Write, test, and monitor JavaScript automations inside Home Assistant.**

Put device-specific entity IDs behind stable aliases, share logic through libraries, and see what ran, how long it took, and where it failed. Script Studio runs as a Home Assistant OS app and opens from the sidebar through Ingress.

[![Add to Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fbuuuudzik%2FHA-Script-Studio)

[![Buy me a coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/buuuudzik)

![Script Studio object table with live values, previous values, and tags](script_studio/screenshots/objects.png)

### What you can build

- **Automations that survive device swaps.** Assign an alias such as `Kitchen_Temperature` to an entity. Point the alias at a replacement sensor when you change hardware. Group objects with tags and reuse those groups in triggers and scripts.
- **JavaScript with an editor built for Home Assistant.** Write modern JavaScript with `import` and `await`. The editor autocompletes the API, aliases, tags, libraries, and Companion notification targets. Format the code, see lint warnings, and manually test a hook with sample input.
- **Built-in automation modules.** Combine motion sensors, compare states, calculate P/PI/PID output, estimate solar position for shades, or check GPS distances and zones. Each module includes documentation and an import example.
- **Triggers for events, schedules, and dashboard actions.** React to entity changes, set several calendar rules, run at a fixed interval, or send a command to a script from a dashboard button. Lifecycle hooks help decide what to restore after a restart.
- **State and traffic controls.** Read current and previous values from the synchronized cache, query Recorder history for multiple objects, and keep JSON state in `ctx` or shared `storage`. Configure throttling, timeouts, and command queue limits for busy automations.
- **Portable backups.** Export and restore the workspace, library descriptions, runtime settings, and persistent memory from **Settings**.
- **A place to see what happened.** Search logs and alerts, inspect or clear script memory from the console, and filter execution statistics by script or triggering entity.

### Install from the app store

1. Click **Add to Home Assistant** and confirm. To add it manually, open **Settings → Apps → Install app → ⋮ → Repositories** and enter `https://github.com/buuuudzik/HA-Script-Studio`.
2. Open **Script Studio** in the store, choose **Install**, then **Start** and **Open Web UI**. Enable **Show in sidebar** if you want a shortcut. Home Assistant builds the app on your device for `amd64` or `aarch64`.

If you already use the Samba installation, export a backup under **Script Studio → Settings → Backup** and restore it in the repository installation. Home Assistant gives each installation a separate app ID.

### Local installation via Samba

1. Copy the [`script_studio` app directory](script_studio/) into the Home Assistant OS Samba share `local_apps`, as `local_apps/script_studio`. If you use Terminal & SSH, the destination is `/local_apps/script_studio`. Check that `config.yaml` sits directly inside that directory. The app supports `amd64` and `aarch64`.
2. Open **Settings → Apps → Install app** in Home Assistant and use **Check for updates** from the store menu. Open **Script Studio** in the local apps section.
3. Select **Install**, then **Start** and **Open Web UI**. Enable **Show in sidebar** if you want a shortcut.

[Home Assistant instructions for installing a local app](https://contributors.home-assistant.io/apps/guides/testing/#a-real-device)

### Your first automation

1. In **Objects**, add a temperature sensor with the alias `Kitchen_Temperature` and give it a **Read-only** access mode.
2. In **Scripts**, select **Add script** and name it **Kitchen climate**. In **Triggers and execution**, add `Kitchen_Temperature` under **onEvent aliases** and enable **Run onEvent only for valid values**.
3. Paste the code below into **onEvent** and save. In **Manual test**, choose `onEvent`, select the alias, and enter `27` as the event state. Check **Logs and alerts**, then enable the script from the table when you're ready.

```js
const value = event.getValue();
const previous = event.getPreviousValue();
ctx.lastReadingAt = event.getTimestamp();

log(event.getAlias(), { previous, value });

if (typeof value === 'number' && value >= 26 &&
    (typeof previous !== 'number' || previous < 26)) {
  alert(`Kitchen is warm: ${value} °C`);
}
```

![JavaScript hook editor with an alias-based automation and a manual test panel](script_studio/screenshots/script-editor.png)

**Invocations** shows the count, duration, and result of executions. Use the script or entity filters to investigate a specific automation. The screenshots use sample data.

![Invocation statistics and recent execution results](script_studio/screenshots/invocations.png)

### Languages and API reference

Script Studio follows the Home Assistant interface language when available. English is the fallback. Choose **Settings → Interface language** to override it in your browser. The interface is available in English, Polish, German, and Spanish.

Open **API guide** in the app, or read the reference here. [English API guide](script_studio/DOCS.en.md) · [Polska instrukcja API](script_studio/DOCS.md)
