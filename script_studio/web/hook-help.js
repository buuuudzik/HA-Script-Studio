export const hookHelp = {
  onInit: {
    text: [
      'Runs when the script starts. Use lifecycle.getReason() to tell why and ctx to restore or initialize saved state.',
      'Uruchamia się przy starcie skryptu. Użyj lifecycle.getReason(), aby sprawdzić przyczynę, oraz ctx, aby odtworzyć lub zainicjować stan.',
      'Läuft beim Start des Skripts. lifecycle.getReason() liefert den Grund. Mit ctx kannst du den gespeicherten Zustand wiederherstellen oder initialisieren.',
      'Se ejecuta al iniciar el script. Usa lifecycle.getReason() para consultar el motivo y ctx para recuperar o inicializar el estado guardado.',
    ],
    example: 'ctx.startedAt ??= new Date().toISOString();\nlog(lifecycle.getReason(), lifecycle.getInactiveMs());',
  },
  onEvent: {
    text: [
      'Runs when an entity matching a trigger alias or tag reports a change. event contains the alias and both values. Check validity before acting.',
      'Uruchamia się po zmianie encji pasującej do aliasu lub tagu wyzwalacza. event zawiera alias i obie wartości. Sprawdź poprawność stanu przed wykonaniem akcji.',
      'Läuft bei Änderungen einer Entität, die zu einem Auslöseralias oder Tag passt. event enthält den Alias und beide Werte. Prüfe den Zustand vor einer Aktion.',
      'Se ejecuta cuando cambia una entidad que coincide con un alias o una etiqueta del disparador. event contiene el alias y ambos valores. Comprueba el estado antes de actuar.',
    ],
    example: 'if (event.isValueValid()) {\n  log(event.getAlias(), event.getPreviousValue(), event.getValue());\n}',
  },
  onCommand: {
    text: [
      'Runs when Home Assistant sends a script_studio_command event to this script ID. Read the command name and optional payload from event.',
      'Uruchamia się, gdy Home Assistant wyśle zdarzenie script_studio_command do ID tego skryptu. Nazwę komendy i opcjonalne dane odczytasz z event.',
      'Läuft beim Home-Assistant-Ereignis script_studio_command für diese Skript-ID. event enthält den Befehlsnamen und optionale Daten.',
      'Se ejecuta cuando Home Assistant envía el evento script_studio_command a este ID de script. Lee el nombre del comando y los datos opcionales en event.',
    ],
    example: 'if (event.getCommand() === "refresh") {\n  log(event.getPayload());\n}',
  },
  onSchedule: {
    text: [
      'Runs at the times set in the calendar rules. Each rule can use a date, weekdays, and a time zone. Read current entity values through object.get().',
      'Uruchamia się o porach z reguł kalendarza. Reguła może używać daty, dni tygodnia i strefy czasowej. Odczytaj bieżący stan z object.get().',
      'Läuft zu den Zeiten der Kalenderregeln. Jede Regel kann ein Datum, Wochentage und eine Zeitzone nutzen. Lies aktuelle Werte über object.get().',
      'Se ejecuta a las horas de las reglas del calendario. Cada regla puede usar fecha, días de la semana y zona horaria. Consulta los valores actuales con object.get().',
    ],
    example: 'log(object.get("Kitchen_Temperature").getValue());',
  },
  onCyclical: {
    text: [
      'Runs repeatedly at the interval configured in seconds. Use it for periodic checks and controller updates. For calculations, measure the actual elapsed time.',
      'Uruchamia się cyklicznie w ustawionym odstępie sekund. Przydaje się do okresowych kontroli i aktualizacji regulatorów. Do obliczeń używaj faktycznie zmierzonego czasu.',
      'Läuft regelmäßig im eingestellten Sekundenintervall. Geeignet für periodische Prüfungen und Regler. Miss für Berechnungen die tatsächlich verstrichene Zeit.',
      'Se ejecuta en el intervalo configurado en segundos. Sirve para comprobaciones periódicas y reguladores. Para cálculos, mide el tiempo realmente transcurrido.',
    ],
    example: 'const now = Date.now();\nconst elapsedMs = now - (ctx.lastTick ?? now);\nctx.lastTick = now;\nlog(elapsedMs);',
  },
  onExit: {
    text: [
      'Runs during a controlled stop, such as disabling the script or updating its configuration. Keep cleanup short so it can finish before shutdown.',
      'Uruchamia się przy kontrolowanym zatrzymaniu, np. po wyłączeniu skryptu lub zmianie jego konfiguracji. Zadbaj, by czynności końcowe szybko się wykonywały.',
      'Läuft bei einem kontrollierten Stopp, etwa beim Deaktivieren oder Ändern des Skripts. Halte Aufräumarbeiten kurz, damit sie rechtzeitig abschließen.',
      'Se ejecuta durante una parada controlada, por ejemplo al desactivar o modificar el script. Mantén breves las tareas de limpieza.',
    ],
    example: 'ctx.lastStoppedAt = new Date().toISOString();',
  },
  onError: {
    text: [
      'Runs after another hook fails or times out. Use error.hook and error.message to identify the failure and log() or alert() to record it.',
      'Uruchamia się po błędzie lub przekroczeniu limitu czasu innego podskryptu. Sprawdź error.hook i error.message, a wynik zapisz przez log() lub alert().',
      'Läuft nach einem Fehler oder Zeitlimit in einem anderen Hook. error.hook und error.message liefern Details für log() oder alert().',
      'Se ejecuta si otro hook falla o agota el tiempo. Usa error.hook y error.message para identificar el fallo y log() o alert() para registrarlo.',
    ],
    example: 'alert(error.hook, error.message);',
  },
}

export function helpText(help, language) {
  return help.text[{en: 0, pl: 1, de: 2, es: 3}[language] ?? 0]
}
