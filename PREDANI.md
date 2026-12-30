# Předávací dokument: aplikace Odečty měřidel

Stav k 16. 12. 2026, verze aplikace **1.0.9**. Dokument shrnuje vývoj aplikace
(14.–16. 12. 2026), aby na něj mohl navázat jiný Claude nebo člověk bez předchozí konverzace.

- **Aplikace (pro kolegy):** https://fema-m.github.io/odecty-meridel/
- **Zdrojový kód:** https://github.com/fema-m/odecty-meridel (veřejný repozitář, větev `main` = to, co běží)
- **Návod a formát tabulky:** `README.md` v témže repozitáři, včetně hotového zadání pro přípravu Excelu
- **Vzorová tabulka:** `vzor-meridla.xlsx`

---

## 1. K čemu aplikace je

Nahrazuje papírové archy pro **odečty k 31. 12. 2026**, které se pořizují zhruba
**od 20. 12. 2026 do 10. 1. 2027**. Na papíře byla měřidla rozdělená podle druhu a dům se
musel pokaždé dohledávat. V aplikaci kolega vybere dům, ťukne na měřidlo, vyfotí ho, potvrdí
a měřidlo zezelená.

**Kterých měřidel se to týká:** jen těch bez dálkového odečtu. To jsou elektroměr režie domu,
elektroměr výtahu, hlavní vodoměr PVK, plynoměr kotelny a měřidla v malých domech. Vodoměry
a indikátory v bytech se odečítají dálkově specializovanými aplikacemi a sem nepatří.
Měřidel není mnoho.

## 2. Domluvené požadavky (od zadavatele)

1. **Co nejjednodušší a nejlevnější řešení na vyzkoušení.** Bez serveru, bez obchodů s
   aplikacemi, bez poplatků.
2. **Bez čtení stavu z fotky** (žádné OCR). **Zápis stavu je dobrovolný**, na jedno ťuknutí
   navíc. Hlavní je fotka.
3. **Data zůstávají v telefonu.** Odesílají se e-mailem na ťuknutí (fotky + souhrn).
4. **Záměny měřidel jsou vzácné** (asi 1 z 50). Řeší se opakovanou návštěvou, žádné kontroly
   přes QR kódy a podobně.
5. **Elektroměry:** každý má fyzicky tarif T1 i T2. U většiny je na T2 jen malé neměnné číslo
   ze zkoušek, které se zanedbává, takže **většina elektroměrů = jen T1**. Dvoutarifní (dvě
   fotky, dva stavy) se označí v Excelu sloupcem `Tarify = 2`. Elektroměry se značí buď T1/T2,
   nebo 1.8.1/1.8.2, podle typu.
6. **Tabulku měřidel připravuje Claude** z podkladů zadavatele (zadání v `README.md`).

## 3. Jak aplikace funguje

- **Typ:** webová aplikace (PWA), čisté HTML + JavaScript bez sestavování, hostovaná zdarma
  na GitHub Pages. Funguje na Androidu i iPhonu, instaluje se přes „Přidat na plochu“.
- **Seznam měřidel:** zadavatel pošle kolegům Excel. Kolega ho uloží do telefonu a v aplikaci
  dá „Načíst seznam z Excelu“. Když je vyplněný sloupec `Kolega`, vybere si své jméno a vidí
  jen své domy.
- **Odečet:** ťuknutí na měřidlo otevře systémový fotoaparát. Fotka se zmenší (delší strana
  1600 px, JPEG kvalita 0,72) a dole se do ní vpíše adresa, měřidlo, tarif, umístění, výrobní
  číslo, datum, čas a jméno. Po „Uložit“ položka zezelená a další na řadě se zvýrazní modře.
- **Uložení:** IndexedDB v telefonu (fotky jako ArrayBuffer kvůli spolehlivosti na iOS).
  Žádný server.
- **Odeslání:** tlačítko „Odeslat odečty“ otevře systémové „Sdílet“ (Web Share API s
  přílohami). Kolega vybere Gmail nebo Outlook. Odejdou fotky a souhrn
  `souhrn_odectu_<jméno>_<datum>.csv`. Zásilky se dělí po max. 15 MB. Náhradní cesta je
  „Stáhnout vše jako ZIP“, kde je souhrn jako `.xlsx`.
- **Souhrn (sloupce):** Adresa, Měřidlo, Tarif, Umístění, Výrobní číslo, Minulý stav, Nový stav
  (zapsaný), Odečteno (datum a čas nebo „NEODEČTENO“), Odečetl, Fotka (soubor), Poznámka.
- **Offline:** service worker. Po prvním otevření jde aplikace i bez internetu (sklepy).
- **Aktualizace:** při každém spuštění s internetem se načte nejnovější verze z GitHub Pages.
  Data v telefonu zůstávají.

## 4. Ověřená zjištění a úskalí

| Zjištění | Jak ověřeno | Řešení v aplikaci |
|---|---|---|
| **Chrome na Androidu odmítne sdílení, když je mezi přílohami `.xlsx`** (chyba „Permission denied“). Povoluje obrázky, PDF, audio/video a pár textových typů včetně `.csv`. | Zadavatel na svém Androidu 14. 12.; zdroje o seznamu povolených typů souborů v Chromiu | Souhrn se sdílí jako CSV (středník, UTF-8 s BOM, otevře se správně v českém Excelu). Když telefon odmítne i CSV, aplikace nabídne poslat jen fotky. |
| **Odesílání funguje jen z aplikace spuštěné z ikony na ploše.** V prohlížeči nebo v okně otevřeném z Gmailu či GitHubu vrací „Permission denied“. | Zadavatel na Androidu 14. 12. | Mimo plochu se ukáže žluté upozornění s návodem (Android i iPhone) a srozumitelná chybová hláška. |
| **Na iPhonu má aplikace na ploše oddělené úložiště od Safari.** Fotky pořízené v Safari se do ní nepřenesou. | Známé chování iOS, na zařízení neověřeno | Upozornění pro iPhone: nejdřív přidat na plochu, pak teprve fotit. |
| **iOS může mazat data webů**, které se nepoužívají (uvádí se 7 dní). Aplikace na ploše má být výjimkou, Apple to ale jasně nedokumentuje. | Komunitní zdroje | Doporučeno odesílat průběžně, ideálně denně. |
| **Přiřazení tarifů se ve zdrojích liší.** ČEZ Distribuce: T1 = 1.8.1 = vysoký tarif, T2 = 1.8.2 = nízký tarif. SPP a jeden další web uvádějí opak. Domy jsou zřejmě v Praze (PREdistribuce), její zdroj nebyl nalezen. | Weby ČEZ Distribuce, SPP, další | Aplikace píše jen označení z displeje („T1 · 1.8.1“, „T2 · 1.8.2“), nikdy „nízký/vysoký“. Přiřazení k sazbě se dělá až při zpracování. |
| **GitHub Pages a telefon drží soubory v mezipaměti** (podle dostupných informací asi 10 min). | Ze znalostí, přímo neověřeno | Po nahrání nové verze počkat asi 10 min, aplikaci úplně zavřít a otevřít. Verze je vidět v Nastavení. |
| **Aplikace se kolegům aktualizuje sama.** | Ověřeno při verzích 1.0.1–1.0.5 | Během odečtů (20. 12.–10. 1.) měnit jen v nutném případě a každou změnu předem otestovat. |
| **Web Share neumí předvyplnit adresáta e-mailu.** | Vlastnost Web Share API | E-mail z Nastavení se zobrazí v textu zprávy, adresu vybírá kolega. |

## 5. Ověřeno a neověřeno

**Ověřeno na skutečném telefonu (Android, zadavatel):** instalace na plochu, ukázková data,
focení, zezelenání, zápis stavu, odeslání e-mailem i se souhrnnou tabulkou, automatická
aktualizace na novou verzi.

**Ověřeno jen v emulátoru (Playwright, Chromium, profil Pixel 7 a iPhone 13):** import Excelu
(i s fill-down adresy a sloupcem Kolega), dvoutarifní elektroměry, štítek T1 u jednotarifních,
obnova ukázkových dat po aktualizaci, ZIP, simulované odmítnutí .xlsx a CSV.

**Neověřeno:** **iPhone na skutečném zařízení** (focení, uložení, odeslání, chování úložiště).
Dále načtení skutečné tabulky měřidel a větší počet fotek (rozdělení do více e-mailů).

## 6. Tabulka měřidel (Excel)

Hlavička v tomto pořadí: **Adresa | Měřidlo | Tarify | Umístění | Výrobní číslo | Poslední stav |
Poslední stav T2 | Poznámka | Kolega | Info o domě**.

Povinné jsou jen Adresa a Měřidlo. Aplikace snese i jiné pořadí a podobné názvy sloupců,
adresu stačí uvést jen u prvního měřidla domu. Podrobná pravidla a **hotové zadání pro Clauda**
jsou v `README.md`, oddíl „Zadání pro Clauda: příprava tabulky měřidel“.

**Důležité pro opakované načtení:** každé měřidlo má interní označení odvozené z kombinace
*adresa + měřidlo + umístění + výrobní číslo* (u dvoutarifních s příponou `-t1`/`-t2`). Když
se v nové verzi tabulky některý z těchto údajů změní, aplikace měřidlo považuje za nové a
dřívější fotku k němu nepřiřadí. Překlepy je proto lepší opravit **před** rozesláním kolegům.

## 7. Technika (pro úpravy kódu)

- **Soubory:** `index.html`, `app.js` (veškerá logika), `style.css`, `sw.js` (offline),
  `manifest.webmanifest`, `icons/`, `lib/xlsx.full.min.js` (SheetJS 0.18.5), `lib/jszip.min.js` (JSZip 3.10.1).
- **Nasazení:** push do větve `main` repozitáře `fema-m/odecty-meridel` (organizace FEMA-M, správce účet javonfema). GitHub Pages
  (zdroj: main, kořen) se zveřejní sám za 1–10 min.
- **Při každé změně zvýšit verzi na dvou místech:** `APP_VERSION` v `app.js` a `CACHE` v `sw.js`.
- **Lokální test:** `python3 -m http.server` v kořeni repozitáře a otevřít `http://localhost:8000`.
  Testy jsem psal jako jednorázové skripty v Playwrightu: emulace telefonu, `setInputFiles` na
  skrytý `#cam` místo fotoaparátu, `navigator.share` nahrazený zachytávací funkcí.
- **Uložená data:** IndexedDB `odecty-meridel`, úložiště `kv` (nastavení, seznam měřidel),
  `readings` (odečty bez fotek, klíč = id položky) a `photos` (fotky).
- **Ukázková data:** nastavení `demo` je `true` pro ukázku, `false` pro skutečný Excel. Ukázka se
  při spuštění obnoví na aktuální podobu, skutečný seznam se nikdy nepřepisuje.

## 8. Historie verzí

| Verze | Datum | Změna |
|---|---|---|
| 1.0.0 | 14. 12. | První verze: výběr domu, focení, zezelenání, import Excelu, odeslání přes Sdílet / ZIP, offline |
| 1.0.1 | 14. 12. | Souhrn při sdílení jako CSV (Chrome odmítá .xlsx), pojistka „jen fotky“ |
| 1.0.2 | 14. 12. | Upozornění na spouštění z plochy |
| 1.0.3 | 14. 12. | Dvoutarifní elektroměry (T1 · 1.8.1 a T2 · 1.8.2), sloupce Tarify a Poslední stav T2 |
| 1.0.4 | 14. 12. | Ukázková data se po aktualizaci obnoví, tlačítko „Nahrát ukázková data“ |
| 1.0.5 | 14. 12. | Jednotarifní elektroměr se štítkem T1 · 1.8.1; zadání pro přípravu tabulky v README |
| 1.0.6 | 16. 12. | Nepovinný sloupec „Info o domě“: rámeček „O domě“ nahoře na obrazovce domu (přístup, kontakty, co se neodečítá a proč). Interní označení měřidel se nemění, dřívější odečty zůstávají. Verze 1.0.5 sloupec jen ignoruje. Ověřeno lokálně (mobilní zobrazení), na telefonu zatím ne |
| 1.0.7 | 16. 12. | Výchozí adresa pro odesílání "Komu posílat" je jan.vokrouhlecky@fema-m.cz (konstanta ODECTY_EMAIL v app.js), prázdné pole se doplní samo, telefon už do pole nenabízí vlastní adresu (autocomplete off). Sdílení přes Web Share příjemce předvyplnit neumí, adresa se jen zobrazí jako pokyn |
| 1.0.8 | 16. 12. | Nepovinný sloupec "Typ objektu": hodnota "byt" = ikona postele místo domku v seznamu objektů (PR-1). Interní označení měřidel se nemění |
| 1.0.9 | 16. 12. | Nepovinný sloupec "Dálkový odečet" (např. "16 ks"): v seznamu objektů pod počítadlem 💻 a počet rádiových vodoměrů, které se v domě čtou notebookem mimo aplikaci |
| 1.0.10 | 29. 12. | Odeslání po částech nejvýš 10 souborů (Chrome víc odmítne chybou „Permission denied“) |
| 1.0.11 | 30. 12. | Tlačítko „z galerie“ u každého neodečteného měřidla (skryté pole `#gal` bez `capture`): vložení fotky, kterou kolegovi někdo poslal. Popisek pod fotkou, v souhrnu poznámka „fotka vložená z galerie“. Uložená data a sloupce souhrnu se nemění |
| 1.0.12 | 30. 12. | Tlačítka „z galerie“ u měřidel zrušena (rušila, situace je výjimečná). Místo nich jeden šedý odkaz „Mám fotku od někoho jiného“ pod seznamem: po ťuknutí měřidla otevírají galerii, po jedné fotce se vrátí focení. Foťák spuštěný z webu vlastní tlačítko galerie nemá, pole bez `capture` by se ptalo u každého měřidla |

## 9. Otevřené úkoly

1. **Otestovat na iPhonu** (instalace na plochu, focení, odeslání) **před 20. 12.**
2. **Připravit skutečnou tabulku měřidel** podle zadání v README, s kontrolním výpisem
   (počty za kolegu, dvoutarifní elektroměry, chybějící údaje).
3. **Jednostránkový návod pro kolegy:** instalace na plochu, načtení Excelu, focení, odeslání.
   Zdůraznit, že se vše dělá z ikony na ploše.
4. Rozeslat kolegům odkaz a tabulku, s každým projít první instalaci.
5. Během odečtů neměnit aplikaci bez nutnosti.
6. Případně později: sběr dat na server místo e-mailu, zabalení do nativní aplikace
   (Capacitor), čtení stavu z fotky. Zatím se nechce.
