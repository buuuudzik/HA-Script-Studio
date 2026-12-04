# Aplikacje Home Assistant

[English](README.md)

## Script Studio

**Pisz, testuj i monitoruj automatyzacje JavaScript w Home Assistant.** Nadaj encjom stałe aliasy, grupuj je tagami i przenoś wspólny kod do bibliotek. Edytor podpowiada metody API, aliasy i tagi, a dziennik i statystyki pokazują, co się uruchomiło i ile trwało.

[![Dodaj do Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fbuuuudzik%2FHA-Script-Studio)

[![Buy me a coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/buuuudzik)

![Widok obiektów z przykładowymi wartościami i tagami](script_studio/screenshots/objects.png)

### Zainstaluj ze sklepu aplikacji

1. Kliknij **Dodaj do Home Assistant** i potwierdź dodanie repozytorium. Możesz też wkleić adres `https://github.com/buuuudzik/HA-Script-Studio` w **Ustawienia → Aplikacje → Zainstaluj aplikację → ⋮ → Repozytoria**.
2. W sekcji **Home Assistant Apps** zainstaluj i uruchom **Script Studio**. Wybierz **Otwórz interfejs WWW** lub przypnij aplikację do paska bocznego.

Supervisor buduje obraz na Twoim urządzeniu. Obsługiwane są `amd64` i `aarch64`.

### Pierwsza automatyzacja

1. W **Obiektach** dodaj czujnik temperatury i przypisz mu alias `Kitchen_Temperature`.
2. W **Skryptach** utwórz skrypt. W **Wyzwalacze i wykonanie** dodaj alias do listy wyzwalaczy `onEvent`.
3. Wklej poniższy kod do `onEvent`, zapisz i uruchom **Test ręczny** z przykładowym stanem. Sprawdź **Dziennik i alerty** i włącz skrypt.

```js
log(event.getAlias(), event.getPreviousValue(), event.getValue());
```

![Edytor JavaScript z podskryptem onEvent i testem ręcznym](script_studio/screenshots/script-editor.png)

### Przeniesienie instalacji lokalnej

Jeśli używasz wersji z Samby, pobierz kopię w **Ustawienia → Kopia zapasowa** i przywróć ją w aplikacji z repozytorium. Home Assistant nadaje każdej instalacji własny identyfikator. [Instrukcja API i konfiguracji](script_studio/DOCS.md)
