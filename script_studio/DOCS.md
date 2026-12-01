# Script Studio 0.2.58

## Obiekty i biblioteki

W tabelach kliknij nagłówek, aby sortować rosnąco, malejąco lub wyłączyć sortowanie. Przytrzymaj Shift albo włącz **Sortowanie wielokolumnowe**, aby dodawać kolejne kolumny. Numer przy strzałce oznacza priorytet.

W sekcji **Obiekty** przypisz alias, np. `Kuchnia_Temperatura`, do ID encji, np. `sensor.temperatura_kuchnia`. Pole **ID encji** umożliwia wyszukiwanie po nazwie i identyfikatorze w Home Assistant. Pole **Alias** podpowiada wolne nazwy na podstawie wybranej encji. Po podmianie ID kod nadal używa tego samego aliasu. Zmiana nazwy aliasu aktualizuje konfigurację wyzwalaczy i rozpoznane odwołania w kodzie, np. `object.get("Alias")`, `history.get(["Alias"])` i porównania z `event.getAlias()`. Aliasy tworzone dynamicznie i odwołania w kodzie z błędem składni wymagają ręcznej aktualizacji. Historia odczytywana przez alias dotyczy aktualnie przypisanej encji i zakresu przechowywanego przez Recorder.

Tabela obiektów pokazuje aktualne wartości i tagi. Przy dostępie **Odczyt i zapis** możesz kliknąć bieżącą wartość obsługiwanej encji. Wartość logiczna przełącza się od razu, a dla liczby, tekstu lub opcji otwiera się formularz. Pole wyszukiwania filtruje po aliasie, ID encji i jej nazwie w Home Assistant. Wartości odświeżają się automatycznie, a kliknięcie aliasu otwiera edycję obiektu w oknie modalnym. Przycisk **Dodaj obiekt** otwiera taki sam formularz dla nowego obiektu. Każdy edytor w oknie modalnym można zamknąć przyciskiem **×**. Wbudowany nasłuch działa w tle dla wszystkich przypisanych encji. **Last updated** pokazuje czas aktualizacji stanu lub atrybutów. **Last changed** pokazuje czas zmiany wartości stanu. Poprzednia wartość to stan sprzed ostatniej zarejestrowanej zmiany. Do czasu pierwszej zmiany może pozostać pusta. Ostatni odczyt jest zapisywany i uzgadniany z Home Assistant po ponownym połączeniu.

Kliknij tag w tabeli lub w ustawieniach wyzwalaczy, aby na żądanie pobrać aktualną listę pasujących aliasów. Alias i tag wyzwalacza wybierzesz z listy filtrowanej podczas pisania. Możesz wybrać wynik strzałkami i klawiszem Enter. Brakujące pozycje są oznaczane w edytorze wyzwalaczy i w rozpoznanych odwołaniach w kodzie. W edytorze obiektu możesz wybrać tag z listy lub utworzyć nowy. Możesz dodać dowolne tagi, np. `kuchnia, temperatura`. Wybierz typ wartości, jeśli zależy Ci na zachowaniu typu po podmianie encji. Typ automatyczny przekształca `on/off` na wartości logiczne i liczbowe stany na liczby. Typ tekstowy zachowuje tekst. Stany `unknown` i `unavailable` zwracają `null`.

W sekcji **Biblioteki** kliknij nazwę, aby otworzyć edytor w oknie modalnym, lub wybierz **Dodaj bibliotekę**. Wersję możesz ustawić ręcznie, a czas ostatniej aktualizacji jest zapisywany przy zmianie nazwy, wersji lub kodu. Zapisz bibliotekę o nazwie `temperatura` z kodem:

```js
export const zaCieplo = value => value !== null && value > 26;
```

## Skrypty i harmonogram

Przycisk **?** po prawej stronie edytora podskryptu rozwija pomoc dopasowaną do jego typu, wraz z krótkim przykładem.

W zakładce **Skrypty → Zarządzaj kategoriami** możesz tworzyć również puste kategorie, zmieniać ich nazwy i usuwać je. Zmiana nazwy aktualizuje przypisane skrypty. Usunięcie zostawia je bez kategorii.

W edytorze możesz przypisać skrypt do kategorii. **Utwórz kopię** przenosi wszystkie podskrypty i ustawienia z formularza do nowego, wyłączonego skryptu. Kopia dostaje nowe ID, a zapisany skrypt ma własny pusty `ctx`. **Kopiuj JSON** kopiuje definicję z formularza. Tabela skryptów umożliwia filtrowanie i grupowanie według kategorii.

W polu **Szukaj skryptów** możesz wpisać fragment nazwy, aliasu lub tagu wyzwalacza. Wyszukiwanie działa także dla skryptów wyłączonych. Kliknij nazwę skryptu w tabeli, aby otworzyć edytor i test ręczny w oknie modalnym.

Edytory podskryptów i bibliotek wyróżniają nazwy API Script Studio, podpowiadają znane metody, aliasy, tagi i nazwy bibliotek (także po Ctrl+Spacja), kolorują składnię, numerują linie i automatycznie oznaczają błędy oraz ostrzeżenia ESLint. Przytrzymaj kursor nad podkreśleniem, aby zobaczyć szczegóły. **Formatuj kod** porządkuje kod za pomocą Prettier. Zmiany w edytorze trafiają do konfiguracji po kliknięciu **Zapisz**. Podpowiedzi aliasów i tagów pojawiają się podczas pisania w cudzysłowie i zawężają się do pasujących nazw. Nieznana nazwa w rozpoznanym wywołaniu, np. `object.get("nieznany")`, jest podkreślana w kodzie.

Rozwiń **Wyzwalacze i wykonanie**, aby zmienić warunki uruchamiania i harmonogram. Wybierz układ podskryptów w edytorze. **Jeden edytor** przełącza podskrypt przyciskami. W układzie **Obok siebie** możesz włączyć kilka przycisków naraz. **Pionowo** pokazuje zwijane sekcje jedna pod drugą. Zmiana układu zachowuje wpisany kod. Kropka przy nazwie oznacza podskrypt zawierający kod.

Każdy podskrypt jest osobnym modułem JavaScript. Kod wykonuje się od góry do dołu. Możesz używać `import`, `await` na najwyższym poziomie modułu i współczesnej składni JavaScript. Biblioteki mogą również importować inne biblioteki po nazwie.

- `onInit` wykonuje się przy włączeniu skryptu lub starcie aplikacji.
- `onEvent` wykonuje się, gdy Home Assistant zgłosi `state_changed` dla obiektu pasującego do dowolnego aliasu lub tagu z konfiguracji skryptu. Dopasowanie aliasu i tagu dla tego samego obiektu daje jedno wywołanie. Opcja **Uruchamiaj onEvent tylko dla poprawnych wartości** pomija stany niedostępne, nieznane, niezainicjalizowane i niezgodne z typem. Domyślnie skrypt otrzymuje wszystkie pasujące zdarzenia.
- `onCommand` obsługuje komendę wysłaną przez Home Assistant do tego skryptu.
- `onSchedule` uruchamia się o podanej godzinie w wybranej strefie czasowej. Konkretna data oznacza jedno wykonanie. Bez daty reguła działa w wybrane dni tygodnia lub codziennie, gdy nie wybrano żadnego dnia. **Dodaj regułę czasu** pozwala ustawić do 24 niezależnych terminów. Jeśli kilka reguł pasuje w tej samej minucie, podskrypt uruchomi się raz. Dotychczasowy termin zostaje zachowany jako pierwsza reguła.
- `onCyclical` uruchamia się co podaną liczbę sekund od aktywacji skryptu, np. co 30 sekund. Dotychczasowy kod `onSchedule` z ustawionym interwałem zostaje automatycznie przeniesiony do `onCyclical`.
- `onExit` wykonuje się przy wyłączeniu skryptu, zmianie jego konfiguracji lub kontrolowanym zatrzymaniu aplikacji.
- `onError` wykonuje się po błędzie albo przekroczeniu limitu innego podskryptu. `error.message` zawiera treść błędu, a `error.hook` nazwę podskryptu.

Przykład `onEvent`:

```js
import { zaCieplo } from "temperatura";

const value = event.getValue();
ctx.ostatnieZdarzenie = event.getTimestamp();
storage.ostatniaTemperatura = value;
log(event.getAlias(), event.getTags(), value);

if (zaCieplo(value)) {
  alert("W kuchni jest ponad 26 °C");
}
```

Harmonogram działa, gdy aplikacja i skrypt są uruchomione. Po wznowieniu aplikacja nie nadrabia pominiętych terminów. Jeśli zmiana czasu powoduje dwukrotne wystąpienie tej samej godziny lokalnej, termin zostanie zgłoszony raz.

### Limit i nakładające się wywołania

Puste pole limitu używa domyślnych 30 sekund. Wpisz `0`, aby wyłączyć limit. Podczas zatrzymywania aplikacji podskrypty końcowe mają maksymalnie 8 sekund na wywołanie. Limit liczy się od rozpoczęcia wykonania, także podczas oczekiwania na Home Assistant. Wspólne `storage` jest zapisywane kolejno, więc skrypty wykonują się pojedynczo.

- **Kolejkuj** zachowuje do 100 oczekujących wywołań danego skryptu w kolejności zgłoszenia.
- **Pomiń nowe** pomija kolejne wywołanie, jeśli poprzednie trwa lub oczekuje.
- **Zachowaj najnowsze oczekujące** zastępuje oczekujące wywołanie najnowszym. Trwające wykonanie biegnie do końca.

Po przekroczeniu limitu zostaje ostatni zapis `ctx` i `storage`. Akcje już przyjęte przez Home Assistant nadal obowiązują.

## API skryptu

```js
const obj = object.get("Kuchnia_Temperatura");
log(obj); // alias, ID encji, wartość i status
log(obj.getValue(), obj.getPreviousValue(), obj.getLastUpdated(), obj.getLastChanged());

const doba = await history.get("Kuchnia_Temperatura");
const zakres = await history.get("Kuchnia_Temperatura", {
  from: "2026-11-01T00:00:00+01:00",
  to: "2026-11-02T00:00:00+01:00",
});
log(doba.length, zakres.length);

const serie = await history.get(["Kuchnia_Temperatura", "Salon_Temperatura"], {
  from: "2026-11-01T00:00:00+01:00",
  to: "2026-11-02T00:00:00+01:00",
});
log(serie.Kuchnia_Temperatura, serie.Salon_Temperatura);

const historiaWyzwalaczy = await history.get(object.getTriggerAliases());

const czujniki = object.getByTags(["kuchnia", "temperatura"]);
const historiaCzujnikow = await history.get(Object.keys(czujniki));
for (const [alias, czujnik] of Object.entries(czujniki)) {
  log(alias, czujnik.getValue(), historiaCzujnikow[alias].length);
}

await object.get("Wentylator").setValue(true);
```

- `object.get(alias)` zwraca obiekt powiązany z encją. Nieznany alias zgłasza błąd. `getAlias()` zwraca alias, a `getEntityId()` zwraca ID aktualnie przypisanej encji. `log(obj)` pokazuje alias, identyfikator encji, wartość i jej status. Odczyty korzystają z migawki stanów na początku wywołania. `getPreviousValue()` zwraca poprzednią zarejestrowaną wartość lub `null`. `getLastUpdated()` i `getLastChanged()` zwracają czas ISO lub `null`. W trakcie obowiązywania wartości spodziewanej `getValue()` zwraca cel ostatniej komendy. Po wygaśnięciu wraca do rzeczywistego odczytu z cache.
- `obj.getValueConstraints()` zwraca `{min, max, step, options}` z atrybutów encji. Dla liczb `min` i `max` to granice wartości, a dla pól tekstowych granice długości. Brak granicy lub kroku daje `null`, a brak predefiniowanych opcji daje `[]`. Formularz zapisu wyświetla dostępne opcje albo odpowiednie ograniczenia pola.
- `obj.isValueValid()` i `event.isValueValid()` sprawdzają poprawność wartości. `getValueStatus()` zwraca `valid`, `unavailable`, `unknown`, `uninitialized` (brak stanu) lub `invalid` (stan niezgodny z typem obiektu). `getValue()` zwraca `null` przy niepoprawnym stanie. Wartości `0` i `false` są poprawne. W `onCommand` status wartości encji ma wartość `null`.
- `object.getByTags("temperatura")` wyszukuje obiekty po tagu. `object.getByTags(["kuchnia", "temperatura"])` wymaga wszystkich podanych tagów. Aby dopasować dowolny z nich, przekaż `{match: "any"}` jako drugi argument. Wynik to obiekt, w którym kluczami są aliasy, a wartościami obiekty z tymi samymi metodami co `object.get(alias)`. Tagi uwzględniają wielkość liter. Pusta lista lub brak dopasowań zwraca `{}`.
- `object.getTriggerAliases()` zwraca listę aliasów pasujących do wyzwalaczy `onEvent` bieżącego skryptu, w tym dopasowania przez tag. Lista obejmuje skonfigurowane dopasowania także w teście skryptu wyłączonego. Tę samą listę widać w edytorze skryptu.
- `setValue(value)` wywołuje akcję HA i zwraca obietnicę. Dla wartości logicznych obsługuje m.in. `input_boolean`, `switch`, `light` i `fan`. Obsługuje też liczby dla `number` i `input_number` oraz tekst dla `text`, `input_text`, `select` i `input_select`. Używaj `await`, aby obsłużyć ewentualny błąd. Obiekt z ustawieniem **Tylko odczyt** odrzuca zapis także podczas testu ręcznego.
- `history.get(alias, {from, to})` jest asynchroniczne. Domyślny zakres to ostatnie 24 godziny. Dla jednego aliasu wynikiem jest tablica wpisów `{value, timestamp, lastUpdated}`. Dla listy aliasów, np. `history.get(["Kuchnia_Temperatura", "Salon_Temperatura"], {from, to})`, wynikiem jest obiekt z tablicą pod każdym aliasem. Alias bez zapisanej historii ma pustą tablicę. Aliasy wskazujące tę samą encję współdzielą pobranie danych.
- `event.getValue()`, `event.getPreviousValue()`, `event.getAlias()`, `event.getTimestamp()` i `event.getTags()` odczytują dane zdarzenia. `event.getTag()` zwraca pierwszy pasujący tag ze skonfigurowanych tagów obiektu albo `null` przy dopasowaniu po samym aliasie. W `onCommand` użyj `event.getCommand()`, `event.getPayload()` i `event.getTimestamp()`. Komenda nie jest powiązana z obiektem. Poza wywołaniem zdarzeniowym `event` ma wartość `null`.
- `ctx` to osobny obiekt JSON każdego skryptu. Starsza nazwa `context` wskazuje na ten sam obiekt. `storage` to wspólny obiekt JSON wszystkich skryptów. Modyfikuj właściwości tych obiektów. Stan jest zapisywany atomowo po wywołaniu, także po błędzie, o ile da się zserializować. Łączny limit zapisu kontekstu wywołania i wspólnego magazynu wynosi 1 MiB.
- `log(...wartości)` zapisuje wpis dziennika. `alert(...wartości)` zapisuje wyróżniony wpis w zakładce **Dziennik i alerty**. Panel automatycznie odświeża ostatnie 200 wpisów. Wyszukiwanie obejmuje treść, nazwę skryptu i podskrypt. **Wyczyść dziennik** usuwa wszystkie zapisane logi, błędy i alerty z panelu. Wywołanie `log(event)` w `onEvent` zapisuje alias, wartość, tagi i czas zdarzenia.

## Test ręczny

Zapisz skrypt, wybierz podskrypt w sekcji **Test ręczny** i kliknij **Uruchom test**. Możesz testować także skrypty wyłączone. Dla `onEvent` wskaż alias i wpisz stan w formacie HA, np. `on` lub `21.5`. Możesz też podać poprzedni stan. Aby przetestować brak stanu, zaznacz **Brak stanu encji**. Test ręczny wywołuje wybrany podskrypt również dla niepoprawnych wartości, dzięki czemu możesz sprawdzić obsługę takich stanów. Puste pole używa ostatniego odczytu encji. Wynik zawiera logi, alerty, błędy oraz podgląd zmian encji. Odczyty stanu i historii są rzeczywiste. Zapisy encji są symulowane, a zmiany `ctx` i `storage` dotyczą kopii testowej.

Uruchamiaj zaufany kod. Edytor jest funkcją administracyjną, a kontekst JavaScript służy do udostępniania API aplikacji.

## Konsola i pamięć

W zakładce **Konsola** wybierz skrypt, aby obejrzeć jego `ctx` obok wspólnego `storage`. Kliknij nagłówek `ctx` lub `storage`, aby niezależnie zwinąć lub rozwinąć podgląd. Przycisk **Odśwież pamięć** pokazuje ostatni zapisany stan. **Wyczyść ctx** resetuje pamięć wybranego skryptu, a **Wyczyść storage** resetuje wspólną pamięć wszystkich skryptów. Obie operacje wymagają potwierdzenia i czekają na trwające wykonanie.

**Uruchom kod** wykonuje wpisany JavaScript w zakresie wybranego skryptu i pokazuje logi oraz alerty pod edytorem. Kod może używać bibliotek i API Script Studio oraz zapisywać w trwałym `ctx` i `storage`. W konsoli `setValue()` zapisuje stan przez Home Assistant. Do symulacji zmian użyj testu ręcznego w edytorze skryptu.

```js
ctx.licznik = (ctx.licznik ?? 0) + 1;
storage.ostatniLicznik = ctx.licznik;
log(ctx.licznik);
```

Przycisk **Usuń** w edytorze obiektu, skryptu lub biblioteki usuwa zaznaczoną pozycję po potwierdzeniu. Usunięcie skryptu usuwa także jego `ctx`.


## Komendy z dashboardu Home Assistant

Włącz skrypt w Script Studio, wpisz kod w `onCommand` i skopiuj **ID skryptu do onCommand** z jego edytora. ID pozostaje takie samo po zmianie nazwy.

```js
if (event.getCommand() === 'odswiez') {
  const { tryb } = event.getPayload() ?? {};
  log('Odświeżanie', tryb, event.getTimestamp());
}
```

W Home Assistant utwórz skrypt o identyfikatorze `script.komenda_script_studio`. W jego polu YAML wklej poniższy kod i zastąp `s_TUTAJ_WSTAW_ID` ID skryptu z aplikacji.

```yaml
alias: Komenda Script Studio
sequence:
  - event: script_studio_command
    event_data:
      script_id: s_TUTAJ_WSTAW_ID
      command: odswiez
      payload:
        tryb: szybki
```

Dodaj na dashboardzie kartę przycisku wywołującą ten skrypt Home Assistant.

```yaml
type: button
name: Odśwież
tap_action:
  action: perform-action
  perform_action: script.komenda_script_studio
```

Możesz wysłać to samo zdarzenie z automatyzacji lub z **Narzędzia deweloperskie → Zdarzenia**. `payload` jest opcjonalnym JSON-em. Skrypt odbiera komendy, gdy jest aktywny i ma kod w `onCommand`. Komendy korzystają ze zwykłego limitu czasu i strategii nakładających się wywołań. W **Teście ręcznym** wybierz `onCommand`, wpisz nazwę i opcjonalne dane JSON.

## Zapytania HTTP ze skryptu

Wywołaj `await fetch(url, opcje)` w skrypcie, w bibliotece lub w **Konsoli**. Adres HTTP albo HTTPS musi być osiągalny z dodatku Script Studio.

```js
const response = await fetch('http://serwer-lan:8080/api/pomiar');
if (!response.ok) throw new Error('HTTP ' + response.status);
const pomiar = await response.json();
log(pomiar);
```

Aby wysłać JSON, użyj `method`, `headers` i `body`.

```js
const response = await fetch('http://serwer-lan:8080/api/komendy', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ command: 'odswiez', mode: 'szybki' }),
});
if (!response.ok) throw new Error('HTTP ' + response.status);
```

Odpowiedź udostępnia m.in. `ok`, `status`, `headers`, `text()` i `json()`. Jeśli serwer wymaga uwierzytelnienia, przekaż jego dane w nagłówkach. Jedno wywołanie skryptu może wysłać do 20 zapytań. Każde ma limit 8 sekund i 1 MiB na treść żądania oraz odpowiedzi. **Test ręczny** zapisuje podgląd i zwraca pustą odpowiedź HTTP 204. **Konsola** wysyła rzeczywiste zapytania.

## Kolejka komend do encji

Zapisy przez `setValue()` i przez tabelę **Obiekty** trafiają do wspólnej kolejki FIFO. Aplikacja wysyła jedną komendę naraz i po jej zakończeniu czeka ustawiony odstęp. W **Konsola → Kolejka komend Home Assistant** możesz zmienić odstęp (domyślnie 250 ms) i maksymalną liczbę oczekujących (domyślnie 64). Pełna kolejka zwraca błąd. Przekroczenie czasu wykonania usuwa jego jeszcze niewysłane polecenia. Komenda przyjęta przez Home Assistant może się zakończyć po przerwaniu skryptu.

Od chwili wysłania komendy tabela **Obiekty** pokazuje jej cel w kolumnie **Wartość spodziewana**, obok bieżącego odczytu z HA. Przez ten czas `object.get(alias).getValue()` zwraca wartość spodziewaną także wtedy, gdy HA raportuje inny stan. Kolejna komenda do tej samej encji zastępuje cel i rozpoczyna odliczanie od nowa. W **Ustawienia → Kolejka komend Home Assistant** ustawisz czas dla kolejnych komend (domyślnie 2000 ms, 0 wyłącza tę funkcję).

W **Wyzwalacze i wykonanie** ustaw throttle `onEvent` i `onCommand` osobno. Domyślnie każdy wynosi 250 ms. `onEvent` zachowuje ostatnie zdarzenie z serii i zastępuje oczekujące zdarzenie nowszym. `onCommand` pomija komendy przychodzące przed końcem odstępu. Ustawienie 0 wyłącza throttle danego wyzwalacza. W pamięci może czekać do 100 wywołań jednego skryptu i do 512 łącznie.

W **Wyzwalacze i wykonanie** ustaw limit `setValue()` dla pojedynczego wywołania podskryptu. Domyślnie wynosi 20, a 0 blokuje zapisy. Osobny limit na każde ruchome 60 sekund jest współdzielony przez podskrypty i konsolę skryptu. Domyślnie wynosi 60. **Zgłoś błąd** odrzuca obietnicę po przekroczeniu limitu. **Pomiń nadmiar** zwraca `false` i nie wysyła polecenia. Używaj `await`, jeśli chcesz obsłużyć wynik lub błąd. Test ręczny stosuje limit pojedynczego wywołania i symuluje zapisy bez użycia kolejki HA ani zużywania limitu minutowego.

## Statystyki wywołań

Zakładka **Wywołania** pokazuje liczbę uruchomień, średnią liczbę na godzinę, średni i najdłuższy czas wykonania oraz liczbę błędów i przekroczeń limitu. Wybierz ostatnią godzinę lub dobę i opcjonalnie konkretny skrypt. W dolnej tabeli widać czas, podskrypt, encję wyzwalającą i wynik ostatnich wykonań. Możesz zresetować statystyki pojedynczego skryptu lub wybranej encji. Gdy wybierzesz także skrypt, reset encji obejmie tylko wykonania tej encji w tym skrypcie. Encja jest przypisywana do `onEvent` i jego obsługi błędu.

Kolumna **Wysłane komendy** podaje liczbę poleceń przekazanych do Home Assistant w danym wywołaniu, w tym zapisów encji, przełączeń i powiadomień. Podsumowanie **Z komendami** liczy wywołania, w których wysłano co najmniej jedno polecenie. Starsze wpisy bez danych mają oznaczenie „—”, a „≥” wskazuje niepełne dane w podsumowaniu.

Każdy rzeczywiście uruchomiony podskrypt, w tym `onError`, ma osobny pomiar. Czas obejmuje przygotowanie, wykonanie i zapis wyniku. Kolejka, pominięte wyzwalacze, testy ręczne i konsola nie wchodzą do statystyk. Wyniki są liczone w pięciominutowych przedziałach, dlatego granica wybranego zakresu jest przybliżona. Aplikacja przechowuje do 60 000 zagregowanych przedziałów z ostatniej doby i do 200 ostatnich wykonań, zapisując je zbiorczo co 10 sekund i podczas kontrolowanego zatrzymania.


## Wydajność silnika JavaScript

Script Studio używa V8 w Node.js. Jeden worker na instancję wykonuje po jednym podskrypcie naraz. Każde wykonanie dostaje nowe środowisko JavaScript. Dane przekazywane między wywołaniami pozostają w `ctx` i `storage`. Cache V8 przechowuje dane kompilacji kodu i bibliotek. Kod biblioteki nadal wykonuje się w środowisku bieżącego wywołania.

Aplikacja pobiera pierwszą migawkę skonfigurowanych encji przed automatycznym uruchomieniem skryptów. Jeśli Home Assistant jest niedostępny, ponawia synchronizację w tle i uruchamia skrypty po jej powodzeniu. Nasłuch aktualizuje cache na bieżąco. Pełne uzgodnienie odbywa się przy ponownym połączeniu, co minutę przy działającym nasłuchu i co około 5 sekund bez nasłuchu lub po błędzie.

`object.get()` oraz tabela **Obiekty** czytają wyłącznie lokalny cache. Panel otwiera jedno połączenie WebSocket przez Ingress. Tabela pobiera pełną migawkę przy otwarciu, ponownym połączeniu lub zmianie konfiguracji, a w trakcie pracy dostaje tylko zmienione wiersze. Awaryjne odpytywanie HTTP działa tylko wtedy, gdy połączenie WebSocket z panelem jest niedostępne. Podczas przerwy w połączeniu dostępna jest ostatnia znana wartość. Wywołania historii i zapisu encji nadal czekają na Home Assistant. Pierwsze wykonanie po uruchomieniu lub resecie workera może trwać dłużej. Limit czasu podskryptu nadal przerywa pracę, nawet jeśli kod zawiesi worker.

W **Konsola → Silnik JavaScript** zobaczysz użycie sterty, trafienia cache i ostatni czas wykonania. Możesz ustawić limit głównej sterty workera (32–512 MiB) oraz cache (0–32 MiB, gdzie 0 wyłącza cache). Dostępne są osobne akcje czyszczenia cache kodu, odświeżenia stanów HA i resetu workera. Reset workera przerywa trwający kod. Trwały `ctx` i `storage` mają własne przyciski czyszczenia.

## Restart i aktywność skryptu

W `onInit` odczytaj `lifecycle.getReason()`, aby rozróżnić powody uruchomienia.

- `first_start` to pierwsza aktywacja zapisana przez Script Studio.
- `script_updated` oznacza zapis zmienionej definicji aktywnego skryptu.
- `script_restart` oznacza kliknięcie **Restartuj skrypt**. `script_enabled` oznacza ponowne włączenie wcześniej aktywowanego skryptu.
- `app_restart` oznacza ponowne uruchomienie dodatku.
- `home_assistant_restart` oznacza wykryty restart lub start Home Assistant. `home_assistant_reconnect` oznacza odzyskanie połączenia bez potwierdzenia restartu.
- `manual_test` oznacza ręczny test `onInit`.

`lifecycle.getLastActiveAt()` zwraca ostatni znany czas aktywności, a `lifecycle.getInactiveMs()` czas od niego w milisekundach. Aktywność jest zapisywana również bez wywołań, co około 10 sekund oraz przy kontrolowanym zatrzymaniu skryptu. `getLastRunAt()` i `getLastRunAgeMs()` dotyczą ostatniego rzeczywistego wykonania. `getHomeAssistantStartedAt()` zwraca znany czas uruchomienia HA. `getInfo()` zwraca wszystkie te informacje. Brak wcześniejszego pomiaru oznacza `null`.

```js
const { reason, inactiveMs } = lifecycle.getInfo();
log('Uruchomienie', reason, inactiveMs);
if (inactiveMs === null || inactiveMs > 10 * 60_000) {
  const temperatura = object.get('Kuchnia_Temperatura');
  if (temperatura.isValueValid()) {
    ctx.ostatniaTemperatura = temperatura.getValue();
  }
}
```

Po utracie połączenia automatyczne wywołania czekają na powrót HA. Zdarzenia z przerwy i stabilizacji nie są odtwarzane. Aplikacja zachowuje `ctx` i `storage`, czeka ustawiony czas stabilizacji i pobiera świeżą migawkę przed `onInit`. Czas stabilizacji i ID encji Uptime ustawisz w **Konsola → Restart i stabilizacja Home Assistant**. Domyślna zwłoka to 20 sekund. Encja `sensor.uptime` z integracji Uptime pomaga rozpoznać restart HA, także gdy Script Studio było w tym czasie zatrzymane. Bez tej encji aplikacja korzysta ze zdarzeń startu i zatrzymania, a przy braku potwierdzenia zgłasza ponowne połączenie.

## Powiadomienia na telefon

`notify.mobile(telefon, opcje)` wysyła powiadomienie przez usługę Companion w Home Assistant. Wpisz pierwszy argument w cudzysłowie, aby wybrać telefon z podpowiedzi zarejestrowanych usług `notify.mobile_app_*`.

```js
await notify.mobile('notify.mobile_app_moj_telefon', {
  title: 'Kuchnia',
  message: 'Temperatura spadła poniżej 18 °C',
  ttl: 60,
  priority: 'high',
  channel: 'Temperatura',
  vibration: 'double',
});
```

`message` jest wymagane. `title` i pozostałe opcje są opcjonalne. `ttl` to czas życia wiadomości w sekundach. `priority` przyjmuje `normal` lub `high`. `vibration` przyjmuje `none`, `short`, `double`, `long` albo tablicę czasów przerw i wibracji w milisekundach. Wibracja zależy od kanału Android i ustawień telefonu. Android zwykle zapamiętuje wzorzec przy pierwszym utworzeniu kanału. Priorytet i TTL zależą od sposobu dostarczania powiadomienia.

Powiadomienia dzielą kolejkę, limit pojedynczego wykonania i limit minutowy z zapisami do encji. Test ręczny pokazuje podgląd i nie wysyła powiadomienia.

## Język interfejsu

W **Ustawieniach → Język interfejsu** wybierz polski, angielski, niemiecki lub hiszpański. Opcja **Jak w Home Assistant** używa języka otaczającego interfejsu Home Assistant, jeśli jest dostępny i obsługiwany. W pozostałych przypadkach używany jest angielski. Wybór ręczny jest zapisywany w bieżącej przeglądarce.

## Wbudowane biblioteki

Otwórz **Biblioteki → Wbudowane biblioteki**, aby zobaczyć instrukcje, przykłady i skopiować import. Własna biblioteka ma pole **Opis lub instrukcja biblioteki**, w którym możesz zapisać kontrakt modułu i przykłady.

### Ruch i obecność

- `evaluatePresence(sensors, {holdMs, now})` przyjmuje tablicę obiektów `object.get()` albo mapę `object.getByTags()`. Zwraca `{occupied, active, unknown, holdingUntil}`. Niedostępne odczyty dają `null`, jeśli żaden czujnik nie potwierdza obecności. `holdMs` przedłuża obecność po ostatnim przejściu z `true` na `false`, a `holdingUntil` podaje czas końca w milisekundach epoki. Dodaj regularne wywołanie, np. `onCyclical`, jeśli skrypt ma sprawdzać wygaśnięcie bez nowego zdarzenia.
- `summarizeMotion(samples, {from, to})` przyjmuje próbki z `history.get()`. Zwraca `{activeMs, inactiveMs, unknownMs, activations}` dla przedziału od `from` włącznie do `to` wyłącznie. `activations` liczy tylko znane przejścia `false → true`. Początek bez próbki i niedostępne odczyty wnoszą czas do `unknownMs`.

```js
import { evaluatePresence } from 'studio:presence';

const { occupied } = evaluatePresence(object.getByTags('motion'), { holdMs: 90_000 });
if (occupied !== null) log('Obecność', occupied);
```

### Agregacja i porównania

`studio:states` udostępnia `summarize`, `anyOn`, `allOn`, `atLeast` i `compare`. Pierwsze cztery przyjmują tablicę wartości lub mapę obiektów, np. z `object.getByTags()`. `summarize` zwraca `{on, off, unknown, total}`. `anyOn` i `atLeast` zwracają `null`, gdy brakujące dane mogą zmienić wynik. `allOn` dodatkowo zwraca `null` dla pustej listy. `compare(previous, current)` zwraca `turned_on`, `turned_off`, `increased`, `decreased`, `changed`, `unchanged` lub `unknown`.

### Regulatory P, PI i PID

`studio:control` udostępnia `p(options)`, `pi(options)` i `pid(options)`. Wszystkie zwracają `{output, state}`. Podaj `setpoint`, `measurement` i `kp`. PI używa też `ki`, a PID używa `ki` i `kd`. Przy aktywnej całce lub pochodnej podaj dodatnie `dt` w sekundach. Dla zmiennego kroku oblicz rzeczywisty odstęp. Zapisz `state` w `ctx`, aby pamiętać całkę i poprzedni pomiar. Puste `state` zaczyna obliczenia od nowa.

`min` i `max` ograniczają wyjście oraz narastanie całki przy nasyceniu. Opcjonalny `bias` dodaje stałe przesunięcie. Pochodna jest liczona ze zmiany pomiaru i w pierwszym kroku wynosi zero. Dobierz współczynniki i ograniczenia do sterowanego urządzenia.

```js
import { pid } from 'studio:control';

// Przykład dla onCyclical ustawionego na 10 sekund.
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

### Słońce i nasłonecznienie

`solarPosition(point, at)` zwraca `{elevation, azimuth}` w stopniach. Dodatnia wysokość jest nad horyzontem, a azymut rośnie od północy zgodnie z ruchem wskazówek zegara. W zenicie azymut może być `null`. Argument `at` to `Date`, milisekundy epoki lub ISO 8601 ze strefą. Domyślnie używana jest bieżąca chwila.

`solarEvents(point, "YYYY-MM-DD")` oblicza wschód, południe słoneczne, zachód oraz świt i zmierzch cywilny, żeglarski i astronomiczny. Wybierasz datę dla miejscowego dnia słonecznego. Czasy są zwracane jako ISO w UTC, także gdy wypadają w sąsiedniej dacie UTC. Brak przekroczenia danego progu daje `null`. Pole `daylight` opisuje, czy słońce przecina horyzont, trwa dzień polarny, czy noc polarna.

`sunIncidence(position, {azimuth, tilt})` zwraca współczynnik geometryczny od 0 do 1. Nachylenie `0` oznacza powierzchnię poziomą, `90` pionową. Domyślnie jest to pionowa powierzchnia skierowana na południe. Wyniki pasują do reguł oświetlenia i rolet. Wzór jest przybliżony i pomija przeszkody terenowe, pogodę oraz rzeczywiste lokalne warunki refrakcji.

```js
import { solarPosition, solarEvents, sunIncidence } from 'studio:solar';

const home = { lat: 52.23, lon: 21.01 };
const position = solarPosition(home, new Date());
log(solarEvents(home, '2026-06-21').civil.dusk);
log(sunIncidence(position, { azimuth: 270, tilt: 90 }));
```

### Współrzędne i strefy

`studio:geo` przyjmuje punkty w stopniach jako `{lat, lon}`, `{lat, lng}` lub `{latitude, longitude}`. `coordinates(point)` zwraca znormalizowaną parę `{latitude, longitude}`. `distanceMeters(a, b)` mierzy odległość po powierzchni kuli w metrach. `initialBearing(a, b)` zwraca kierunek początkowy od północy geograficznej albo `null` przy niejednoznaczności. `withinRadius(point, center, meters)` uwzględnia granicę strefy.

```js
import { distanceMeters, withinRadius } from 'studio:geo';

const home = { lat: 52.23, lon: 21.01 };
const position = { latitude: 52.231, longitude: 21.012 };
log(distanceMeters(position, home), withinRadius(position, home, 200));
```

### Czas i przedziały godzin

`studio:time` udostępnia sześć funkcji. Znacznik czasu możesz podać jako `Date`, milisekundy od epoki lub ISO 8601 ze strefą, np. `2026-11-30T23:00:00+01:00`.

- `epochMs(at)` normalizuje znacznik do milisekund od epoki.
- `durationMs({days, hours, minutes, seconds, milliseconds})` przelicza podane jednostki na milisekundy. Dzień w tej funkcji to 24 godziny.
- `elapsedMs(since, now)` zwraca różnicę w milisekundach oraz `null`, jeśli `since` nie ma wartości. Domyślnie `now` to bieżąca chwila.
- `addTime(at, duration)` dodaje czas trwania i zwraca ISO w UTC. Dodanie 24 godzin podczas zmiany czasu może dać inną godzinę lokalną następnego dnia.
- `localTime(at, timeZone)` zwraca `{date, time, weekday}`. Poniedziałek ma numer 1, niedziela 7. Domyślna strefa to UTC.
- `inTimeWindow(start, end, {at, timeZone, weekdays})` sprawdza zakres `HH:mm` w wybranej strefie (domyślnie UTC). Początek należy do przedziału, koniec jest wyłączony. Równe granice dają pusty przedział. Zakres nocny należy do dnia rozpoczęcia. Pusta lista dni oznacza każdy dzień.

```js
import { inTimeWindow } from 'studio:time';

if (inTimeWindow('22:00', '06:00', {
  timeZone: 'Europe/Warsaw', weekdays: [1, 2, 3, 4, 5],
})) {
  log('Godziny nocne');
}
```

## Inwersja aliasu logicznego

W edytorze obiektu **Odwróć wartość logiczną** zamienia `true` i `false` wyłącznie dla tego aliasu. Działa w tabeli, historii, bieżącej i poprzedniej wartości, `onEvent` oraz podczas zapisu. Przykład: jeżeli odwrócony alias ma ustawić `true`, aplikacja wysyła do encji polecenie wyłączenia. Pozostałe aliasy wskazujące tę samą encję mogą mieć własne ustawienia. `unknown`, `unavailable`, brak stanu i błędny stan zachowują dotychczasową wartość i status. Przy typie automatycznym liczby i tekst zachowują dotychczasową interpretację.

## Zarządzanie tagami

Pole **Notatka tagu** pozwala opisać jego przeznaczenie. Notatka jest wspólna dla wszystkich aliasów danego tagu i trafia do kopii zapasowej.

Kliknij tag w tabeli lub wybierz **Obiekty → Zarządzaj tagami**. Podgląd pokazuje aktualne przypisania. Wyszukaj i zaznacz kolejne aliasy, a potem wybierz **Przypisz wybrane aliasy**. Dodawanie tagu zachowuje inne tagi tych obiektów.

## Kopia zapasowa

W **Ustawienia → Kopia zapasowa** pobierzesz plik JSON zawierający obiekty, skrypty, biblioteki i ich opisy, `ctx`, `storage` oraz ustawienia silnika, kolejki komend i stabilizacji Home Assistant. Kopia nie zawiera logów, statystyk, historii encji ani wyboru języka w przeglądarce. Maksymalny rozmiar to 32 MiB.

Załaduj plik kopii, sprawdź liczbę pozycji i wybierz **Przywróć kopię**. Po potwierdzeniu aplikacja zastępuje konfigurację i pamięć. Skrypty domyślnie zostają wyłączone. Opcja włączenia przywraca stan aktywności z kopii, a uruchomione skrypty otrzymują w `onInit` przyczynę `backup_restored`.

## Oświetlenie RGB

W edytorze obiektu wybierz typ **RGB (light)** i przypisz encję `light.*`. Przy dostępie **Odczyt i zapis** kliknij bieżącą wartość w tabeli. Sterowanie pokazuje tryby koloru, jasność, temperaturę barwową, efekty, przejście i błysk zależnie od możliwości zgłaszanych przez lampę.

`getValue()` zwraca obiekt z polem `on` i dostępnymi atrybutami Home Assistant, np. `rgb_color`, `brightness` (0–255), `color_mode`, `color_temp_kelvin` i `effect`. Niedostępny stan zwraca `null`. Poprzednie wartości i historia używają tego samego formatu. Historia zawiera atrybuty zapisane przez Recorder. `getLightCapabilities()` podaje tryby, efekty, zakres temperatury oraz obsługę jasności, błysku i przejścia.

```js
const lamp = object.get('Salon_RGB');
log(lamp.getValue(), lamp.getLightCapabilities());
await lamp.setValue({ rgb_color: [255, 80, 25], brightness_pct: 40, transition: 2 });
await lamp.setValue({ on: false, transition: 3 });
```

`setValue()` przyjmuje też `true`, `false`, tablicę RGB, kolor `#RRGGBB` lub `{toggle: true}`. W obiekcie komendy możesz podać jeden z formatów `rgb_color`, `rgbw_color`, `rgbww_color`, `hs_color`, `xy_color`, `color_name`, `color_temp_kelvin` lub `white`, a także ustawienia jasności, kroku jasności, profilu, efektu, przejścia i błysku obsługiwane przez standardowe akcje `light`. Zapisy korzystają ze wspólnej kolejki komend.

## Pauza i zapis do aliasu

```js
if (event.isValueValid() && event.getValue()) {
  await pause(2000);
  await object.setValue(event.getAlias(), false);
}
```

`pause(ms)` czeka podaną liczbę milisekund. Czekanie wlicza się do limitu wykonania. `object.setValue(alias, value)` działa jak `object.get(alias).setValue(value)`, z tymi samymi uprawnieniami i limitami kolejki.

Przycisk **Pokaż diagnostykę** rozwija listę błędów i ostrzeżeń z numerami wierszy. Wybierz wpis i naciśnij Enter, aby przejść do kodu. Instrukcja `return` kończy bieżący podskrypt. Możesz jej użyć na najwyższym poziomie w podskryptach i w konsoli. Podskrypt z takim `return` może importować biblioteki. Deklaracje `export` przenieś do biblioteki.

W `onEvent` możesz też wywołać `await event.setObjectValue(false)` albo `await event.inverseObjectValue()`. Poza zdarzeniem użyj `await object.get(alias).inverseValue()`. Pierwsza metoda zapisuje do aliasu zdarzenia. Druga odwraca bieżący stan logiczny albo zasilanie obiektu RGB. Odczyt przy odwracaniu odbywa się z cache w chwili wykonania komendy w kolejce. Obie metody wymagają aliasu i prawa zapisu. Stan nieznany lub niedostępny przy odwracaniu powoduje błąd bez wysłania komendy.

Automatyczne podskrypty czekają na udane zakończenie `onInit`. Gdy inicjalizacja się nie powiedzie, `onError` może obsłużyć błąd, a automatyczne wyzwalacze pozostają wstrzymane. Ponowna inicjalizacja następuje m.in. po restarcie skryptu lub zmianie kodu. Test ręczny innego podskryptu najpierw wykonuje `onInit` na tej samej izolowanej pamięci testowej.

## Notatki i blokada obiektu

W edytorze obiektu pole **Notatki** pozwala zapisać opis lub informacje serwisowe. Włącz **Zablokuj zapis do encji** i zapisz obiekt, aby zatrzymać sterowanie z Script Studio przez wszystkie aliasy tej encji. Odczyt, zdarzenia i historia nadal działają. Blokada obejmuje tabelę, konsolę, zapis w skryptach i komendy, które w chwili zapisu blokady nadal czekają w kolejce. Komenda wysłana wcześniej do Home Assistant może się jeszcze wykonać. Notatki i blokady są zachowywane w kopii zapasowej.

W polu **Opis aliasu** możesz krótko wyjaśnić, co oznacza alias. Opis jest widoczny w tabeli i można po nim wyszukiwać.
