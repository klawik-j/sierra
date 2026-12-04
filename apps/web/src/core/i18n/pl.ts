import { pl as worktime } from "../../features/worktime/pl";
import { pl as contacts } from "../../features/contacts/pl";
import { pl as notes } from "../../features/notes/pl";
import { pl as assets } from "../../features/assets/pl";
import { pl as fields } from "../../features/fields/pl";
import { pl as fieldwork } from "../../features/fieldwork/pl";
import { pl as lpis } from "../../features/lpis/pl";
import { pl as products } from "../../features/products/pl";
import { pl as records } from "../../features/records/pl";
import { pl as satellite } from "../../features/satellite/pl";
import { pl as economics } from "../../features/economics/pl";
import { pl as stock } from "../../features/stock/pl";
import { pl as ksef } from "../../features/ksef/pl";
import { pl as rotation } from "../../features/rotation/pl";
import { pl as files } from "../../features/files/pl";
import { pl as notifications } from "../../features/notifications/pl";
import { pl as team } from "../../features/team/pl";
import { pl as tickets } from "../../features/tickets/pl";
import { pl as auth } from "../../features/auth/pl";
import { pl as settings } from "../../features/settings/pl";
import { pl as dashboard } from "../../features/dashboard/pl";
import { pl as search } from "../../features/search/pl";

/**
 * Polish (source of truth for the key set).
 * Plurals: "one|few|many" chosen from the `n` variable, e.g. "{n} zadanie|{n} zadania|{n} zadań".
 */
export const pl = {
  "app.loadFailed": "Nie udało się wczytać danych. Sprawdź połączenie z internetem i spróbuj ponownie.",

  "common.add": "Dodaj",
  "common.all": "Wszystkie",
  "common.back": "Wróć",
  "common.cancel": "Anuluj",
  "common.close": "Zamknij",
  "common.confirm": "Potwierdź",
  "common.delete": "Usuń",
  "common.done": "Gotowe",
  "common.edit": "Edytuj",
  "common.loading": "Wczytywanie…",
  "common.none": "Brak",
  "common.nothingFound": "Nic nie znaleziono",
  "common.remove": "Usuń",
  "common.retry": "Spróbuj ponownie",
  "common.save": "Zapisz",
  "common.saved": "Zapisano",
  "common.search": "Szukaj",
  "common.you": "Ty",

  "nav.assets": "Zasoby",
  "nav.buildings": "Budynki",
  "nav.contacts": "Kontakty",
  "nav.dashboard": "Pulpit",
  "nav.machines": "Maszyny",
  "nav.main": "Nawigacja główna",
  "nav.more": "Więcej",
  "nav.new": "Dodaj",
  "nav.notes": "Notatki",
  "nav.notifications": "Powiadomienia",
  "nav.settings": "Ustawienia",
  "nav.skip": "Przejdź do treści",
  "nav.team": "Zespół",
  "nav.tickets": "Zadania",
  "org.switch": "Zmień gospodarstwo",

  "more.buildings": "Obory, magazyny, garaże",
  "more.contacts": "Mechanicy, dostawcy, weterynarz",
  "more.notifications": "Przypisania, komentarze, zmiany",
  "more.settings": "Profil, wygląd, gospodarstwo",
  "more.team": "Osoby i uprawnienia",

  "nofarm.create": "Załóż gospodarstwo",
  "nofarm.text": "Twoje konto nie należy teraz do żadnego gospodarstwa. Poproś o link z zaproszeniem albo załóż własne.",
  "nofarm.title": "Brak gospodarstwa",

  "err.already_member": "Ta osoba już należy do gospodarstwa.",
  "err.bad_request": "Nieprawidłowe żądanie.",
  "err.csrf": "Żądanie odrzucone. Odśwież stronę i spróbuj ponownie.",
  "err.email_taken": "Konto z tym adresem e-mail już istnieje. Zaloguj się.",
  "err.forbidden": "Nie masz uprawnień do tej operacji.",
  "err.invalid_credentials": "Nieprawidłowy e-mail lub hasło.",
  "err.invalid_reference": "Wybrany element już nie istnieje. Odśwież i spróbuj ponownie.",
  "err.invite_invalid": "To zaproszenie wygasło lub zostało już wykorzystane. Poproś o nowy link.",
  "err.last_owner": "Gospodarstwo musi mieć co najmniej jednego właściciela.",
  "err.multi_farm_account": "To konto należy też do innego gospodarstwa – hasło może zmienić tylko jego właściciel.",
  "err.not_found": "Nie znaleziono.",
  "err.offline": "Brak połączenia z internetem.",
  "err.rate_limited": "Zbyt wiele prób. Spróbuj ponownie za minutę.",
  "err.server_error": "Coś poszło nie tak. Spróbuj ponownie.",
  "err.signup_disabled": "Zakładanie nowych gospodarstw jest wyłączone.",
  "err.too_large": "Plik jest za duży (maks. 25 MB).",
  "err.unauthorized": "Zaloguj się ponownie.",
  "err.unsupported_type": "Można dodawać tylko zdjęcia i pliki PDF.",
  "err.validation": "Sprawdź wpisane dane.",
  "err.wrong_password": "Obecne hasło jest nieprawidłowe.",

  "invalid.email": "Nieprawidłowy adres e-mail.",
  "invalid.format": "Nieprawidłowy format.",
  "invalid.hours": "Podaj liczbę godzin, np. 2,5.",
  "invalid.max": "Wartość nie może być większa niż {n}.",
  "invalid.maxItems": "Najwyżej {n} pozycji.",
  "invalid.maxLength": "Za długie – najwyżej {n} znaków.",
  "invalid.min": "Wartość nie może być mniejsza niż {n}.",
  "invalid.minLength": "Za krótkie – co najmniej {n} znaków.",
  "invalid.number": "Podaj liczbę, np. 120.",
  "invalid.required": "To pole jest wymagane.",
  "invalid.value": "Nieprawidłowa wartość.",
  "invalid.year": "Podaj rok czterema cyframi (1900–2100), np. 2015.",
  "field.name": "Nazwa",

  "nav.worktime": "Czas pracy",
  "more.worktime": "Godziny pracy – dzień, tydzień, miesiąc",
  "quick.hours": "Godziny pracy",
  "quick.hoursHint": "Ile dziś przepracowano",
  "err.future_date": "Nie można zapisać godzin na dzień, który jeszcze nie nadszedł.",
  "err.worktime_locked": "Ten dzień jest już zamknięty – samodzielnie można poprawiać bieżący i poprzedni miesiąc. O zmianę poproś właściciela lub administratora.",

  "quick.absence": "Urlop lub choroba",
  "quick.absenceHint": "Zgłoś nieobecność – także z wyprzedzeniem",
  "err.no_days": "W tym zakresie nie ma żadnego dnia do zapisania (same soboty i niedziele).",
  "err.too_far_ahead": "Nieobecność można zaplanować najwyżej rok naprzód.",

  "due.inWeek": "Za tydzień",
  "due.overdue": "{n} dzień po terminie|{n} dni po terminie|{n} dni po terminie",
  "due.today": "Dziś",
  "due.tomorrow": "Jutro",
  "time.h": "{n} h",
  "time.justNow": "przed chwilą",
  "time.min": "{n} min",

  "dictate.start": "Dyktuj",
  "dictate.stop": "Zatrzymaj",

  "quick.building": "Budynek",
  "quick.buildingHint": "Obora, magazyn, garaż…",
  "quick.contact": "Kontakt",
  "quick.contactHint": "Mechanik, dostawca, weterynarz…",
  "quick.machine": "Maszyna",
  "quick.machineHint": "Ciągnik, kombajn, samochód…",
  "quick.note": "Notatka",
  "quick.noteHint": "Zapisz lub podyktuj myśl",
  "quick.ticket": "Zadanie",
  "quick.ticketHint": "Naprawa, przegląd, praca do wykonania",
  "quick.title": "Co chcesz dodać?",

  "contact.call": "Zadzwoń",
  "contact.email": "E-mail",
  "contact.navigate": "Nawiguj",
  "contact.sms": "SMS",
  "contact.website": "Strona",

  "nav.fields": "Pola",
  "more.fields": "Działki, granice, powierzchnie",
  "quick.field": "Pole",
  "quick.fieldHint": "Działki i granice z Geoportalu",
  "err.geoportal_busy": "Za dużo zapytań do Geoportalu. Spróbuj ponownie za minutę.",
  "err.geoportal_unavailable": "Geoportal nie odpowiada. Spróbuj ponownie za chwilę.",
  "err.parcel_not_found": "Nie znaleziono działki.",
  "err.too_many_parcels": "Pole ma już maksymalną liczbę działek.",
  "err.boundary_outside_poland": "Granica wychodzi poza Polskę. Sprawdź, czy żaden punkt nie odskoczył daleko.",
  "err.boundary_self_intersects": "Granica przecina samą siebie. Przesuń punkty tak, aby boki się nie krzyżowały.",
  "err.boundary_too_complex": "Granica ma zbyt wiele punktów.",
  "err.boundary_too_large": "Obszar jest zbyt duży – sprawdź, czy żaden punkt nie odskoczył daleko.",
  "err.boundary_too_small": "Obszar jest zbyt mały (pole musi mieć co najmniej 100 m²).",
  "err.exclusion_outside": "Ten obszar nie leży na polu.",
  "err.field_no_boundary": "Pole nie ma jeszcze granicy. Dodaj działki albo narysuj granicę.",
  "err.fields_not_adjacent": "Pola muszą się stykać, aby można je było połączyć.",
  "err.geometry_failed": "Nie udało się wyznaczyć kształtu. Popraw linię lub punkty i spróbuj ponownie.",
  "err.no_parcels": "Pole nie ma działek, z których można wziąć granicę.",
  "err.split_changed": "Granica pola zmieniła się w międzyczasie. Narysuj linię podziału jeszcze raz.",
  "err.split_line_invalid": "Linia podziału przecina samą siebie albo ma za mało punktów.",
  "err.split_line_misses": "Linia nie przecina pola na części. Poprowadź ją w poprzek całego pola.",
  "err.split_piece_too_small": "Jedna z części byłaby za mała (poniżej 100 m²). Przesuń linię.",
  "err.too_many_exclusions": "Pole ma już maksymalną liczbę obszarów wyłączonych.",
  "invalid.area": "Podaj powierzchnię w hektarach, np. 4,25.",
  "nav.crops": "Uprawy",
  "nav.products": "Środki",
  "nav.stock": "Magazyn",
  "nav.rotation": "Płodozmian",
  "more.rotation": "Uprawy pól sezon po sezonie, planowany plon, mapa upraw",
  "more.stock": "Stan środków, braki do zaplanowanych zabiegów",
  "nav.economics": "Ekonomika",
  "more.economics": "Koszty, przychody, wynik pól i upraw",
  "nav.records": "Ewidencje",
  "more.records": "Ewidencja zabiegów ŚOR, karta pola, lista zabiegów",
  "err.unit_mismatch": "Tej jednostki nie da się przeliczyć na jednostkę środka (np. litrów na kilogramy).",
  "more.crops": "Sezony, zabiegi, plony",
  "more.products": "Nawozy, środki ochrony, nasiona",
  "quick.treatment": "Zabieg",
  "quick.treatmentHint": "Oprysk, nawożenie, siew – na którym polu i czym",
  "err.crop_in_use": "Do tej uprawy są zapisane zabiegi lub plony, więc nie można jej usunąć. Można ją poprawić.",
  "err.product_unit_locked": "Środek był już użyty w zabiegach, zakupach lub ma wpisany stan w magazynie, więc nie można zmienić jego jednostki.",
  "err.treatment_done": "Ten zabieg jest już wykonany. Odśwież widok.",
  "err.treatment_has_ticket": "Do tego zabiegu jest już zadanie.",
  "err.satellite_busy": "Serwer liczy teraz inne zdjęcie satelitarne. Spróbuj za chwilę.",
  "err.satellite_unavailable": "Serwis zdjęć satelitarnych nie odpowiada. Spróbuj później.",

  // The texts of a feature live in its folder: features/<name>/pl.ts and en.ts.
  ...assets,
  ...auth,
  ...contacts,
  ...dashboard,
  ...fields,
  ...fieldwork,
  ...lpis,
  ...files,
  ...notes,
  ...notifications,
  ...products,
  ...satellite,
  ...economics,
  ...stock,
  ...ksef,
  ...rotation,
  ...records,
  ...search,
  ...settings,
  ...team,
  ...tickets,
  ...worktime,
} as const;
