# Script Studio

**Write, test, and monitor JavaScript automations inside Home Assistant.**

Give entities stable aliases, group them with tags, and use reusable libraries to build automations that are easy to update when you swap devices.

![Object table with live values, previous values, and tags](screenshots/objects.png)

## Get started

1. Start the app and choose **Open Web UI**. Turn on **Show in sidebar** for quick access.
2. Add a Home Assistant entity in **Objects** and assign it an alias.
3. Add a script, choose the alias under **Triggers and execution → onEvent aliases**, and enter code in **onEvent**. Save the script, then try **Manual test** before enabling it.
4. Open **Invocations** to inspect execution time and results. Use **Logs and alerts** to investigate details.

![JavaScript editor with onEvent selected and a manual test below](screenshots/script-editor.png)

Script Studio supports modern JavaScript, reusable libraries, built-in presence and control modules, formatting, linting, and Home Assistant-aware autocomplete. Read synchronized entity values and Recorder history, schedule scripts, send Companion notifications, and cap write traffic with the shared command queue.

The interface supports English, Polish, German, and Spanish. It follows Home Assistant by default, with a manual override under **Settings → Interface language**. Open **API guide** for examples and reference.
