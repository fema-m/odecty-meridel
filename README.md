# Odečty měřidel – webová aplikace do mobilu

Jednoduchá aplikace pro fotografický odečet měřidel v domech. Funguje na **Androidu i iPhonu**
v prohlížeči, dá se „přidat na plochu“ jako aplikace. **Nemá žádný server.** Data jsou jen
v telefonu, dokud je kolega sám neodešle.

## Jak to funguje

1. **Seznam měřidel** připravíte v Excelu (vzor: `vzor-meridla.xlsx`) a pošlete kolegům.
   Kolega ho v aplikaci načte tlačítkem *Načíst seznam z Excelu*.
2. Kolega vybere **adresu**, ťukne na **měřidlo** a otevře se **fotoaparát**.
3. Po vyfocení ťukne na **✓ Uložit** a měřidlo **zezelená**. Další neodečtené měřidlo
   v objektu se zvýrazní modře.
   **Fotku, kterou mu někdo poslal** (když se k měřidlu nedostal), vloží přes nenápadný odkaz
   **Mám fotku od někoho jiného** pod seznamem měřidel: ťukne na něj, pak na měřidlo a otevře se galerie
   (od verze 1.0.12). Další měřidlo se zase fotí. Popisek je pod fotkou, aby nezakryl číselník, a píše se v něm
   i v Poznámce souhrnu, že fotka je z galerie. Datum „Odečteno“ je u ní den vložení, ne vyfocení.
4. **Stav** může volitelně zapsat (tlačítko *✎ Zapsat stav*), jinak stačí fotka.
5. Tlačítko **📤 Odeslat odečty** otevře systémové „Sdílet“. Kolega zvolí e-mail a pošle
   fotky a souhrn jako tabulku **CSV** (otevře se v Excelu). Fotky se automaticky rozdělí
   do zásilek po max. 15 MB. Náhradní cesta: *Stáhnout vše jako ZIP* (v ZIPu je souhrn jako .xlsx).
   Proč CSV: Chrome na Androidu odmítá sdílet soubory .xlsx (chyba „Permission denied“), CSV povoluje.
   Kdyby telefon odmítl i CSV, aplikace nabídne poslat samotné fotky.

Do každé fotky se dole vpíše adresa, měřidlo, umístění, výrobní číslo, datum, čas a jméno
kolegy. Soubor se pojmenuje např. `2026-12-21_0915_lipova-12-praha-2_elektromer-vytah_41-552-288.jpg`.

### Tabulka měřidel (Excel)

| Sloupec | Povinný | Poznámka |
|---|---|---|
| Adresa | ano | stačí jen u prvního měřidla domu, prázdné řádky pod ní patří ke stejnému domu |
| Měřidlo | ano | např. „Elektroměr – výtah“; podle slov elektro/voda/plyn se zvolí ikona |
| Tarify | ne | u dvoutarifního elektroměru `2` (nebo `ano`, `T1+T2`, `1.8.1+1.8.2`); stačí i slovo „dvoutarifní“ v názvu měřidla |
| Umístění | ne | sklep, strojovna… |
| Výrobní číslo | ne | |
| Poslední stav | ne | zobrazí se kolegovi pro kontrolu; u dvoutarifního = T1 (1.8.1) |
| Poslední stav T2 | ne | jen u dvoutarifního elektroměru = T2 (1.8.2) |
| Poznámka | ne | např. „klíč u správce“ |
| Kolega | ne | když je vyplněn, kolega si po načtení vybere své jméno a uvidí jen své objekty |
| Info o domě | ne | od verze 1.0.6: zobrazí se v rámečku nahoře na obrazovce domu (přístup, kontakty, co se v domě neodečítá a proč). Stačí u prvního měřidla domu, body oddělit novým řádkem v buňce nebo „ · “ |
| Typ objektu | ne | od verze 1.0.8: "byt" = v seznamu objektů ikona postele místo domku. Cokoli jiného nebo prázdné = domek |
| Dálkový odečet | ne | od verze 1.0.9: neprázdné (např. "16 ks") = v seznamu objektů pod počítadlem 💻 s počtem rádiových vodoměrů, které se v domě odečítají notebookem mimo aplikaci |

Pořadí řádků = pořadí v aplikaci (doporučeno řadit podle trasy obchůzky).

**Jednotarifní elektroměr** (sloupec *Tarify* prázdný) má jednu položku se štítkem **T1 · 1.8.1**,
fotí se jen T1. Na displeji sice bývá i T2, ale jen s malým neměnným číslem ze zkoušek, které se zanedbává.

**Dvoutarifní elektroměr** se v aplikaci zobrazí jako dvě položky, **T1 · 1.8.1** a **T2 · 1.8.2**.
Každá má vlastní fotku a vlastní (dobrovolný) stav. Měřidlo je hotové, až jsou zelené obě.
Aplikace záměrně nepíše „nízký/vysoký tarif“, protože zdroje se v přiřazení rozcházejí
(ČEZ Distribuce: T1 = 1.8.1 = vysoký tarif, T2 = 1.8.2 = nízký tarif; některé weby uvádějí opak).
Používá jen označení, které je přímo na elektroměru.

### Souhrn, který přijde e-mailem (`souhrn_odectu_<jméno>_<datum>.csv`)

Adresa · Měřidlo · Tarif · Umístění · Výrobní číslo · Minulý stav · Nový stav (zapsaný) ·
Odečteno (datum a čas, nebo „NEODEČTENO“) · Odečetl · Fotka (název souboru) · Poznámka

## Instalace do telefonu

Aplikace musí běžet z adresy `https://…` (kvůli ukládání v telefonu a režimu offline).
- **Android (Chrome):** otevřít odkaz → menu ⋮ → *Přidat na plochu* / *Instalovat aplikaci*.
- **iPhone (Safari):** otevřít odkaz → tlačítko *Sdílet* → *Přidat na plochu*.
  Na iPhonu je důležité spouštět aplikaci **z ikony na ploše**, ne ze Safari, jinak hrozí,
  že iOS uložená data po čase smaže.

**Odesílání funguje jen z aplikace spuštěné z ikony na ploše.** V prohlížeči nebo v okně
otevřeném z jiné aplikace (Gmail, GitHub…) telefon sdílení odmítne chybou „Permission denied“.
Ověřeno na Androidu 14. 12. 2026. Mimo plochu aplikace sama zobrazí upozornění s návodem.
Na iPhonu má aplikace na ploše oddělené úložiště od Safari, takže fotky pořízené v Safari
se do ní nepřenesou. Proto začít fotit až z ikony.

Po prvním otevření funguje i bez internetu (sklepy). Internet je potřeba jen k odeslání.

## Upozornění

- Fotky jsou jen v telefonu. Doporučeno **odesílat průběžně** (např. každý den), ne až na konci.
- Smazání dat prohlížeče / odinstalace aplikace smaže i neodeslané fotky.
- Odeslání přes „Sdílet“ neumí předvyplnit adresáta. E-mail z nastavení se zobrazí v textu
  zprávy, adresu je potřeba vybrat v poštovní aplikaci.

## Technika

Čisté HTML + JavaScript bez sestavování. `index.html`, `app.js`, `style.css`,
`sw.js` (offline), `manifest.webmanifest`. Knihovny v `lib/`: SheetJS 0.18.5 (Excel),
JSZip 3.10.1. Data jsou v IndexedDB prohlížeče.

Lokální spuštění: `python3 -m http.server` a otevřít `http://localhost:8000`.

---

## Zadání a domluvené požadavky (zapamatováno)

- **Účel:** odečty k **31. 12. 2026**, pořizují se cca **20. 12. 2026 – 10. 1. 2027**.
- **Jaká měřidla:** jen ta bez dálkového odečtu: elektroměr režie domu, elektroměr výtahu,
  hlavní vodoměr PVK, plynoměr kotelny, měřidla v malých činžácích. Vodoměry a indikátory
  v bytech se odečítají dálkově jinými aplikacemi a sem nepatří. Měřidel není mnoho.
- **Dvoutarifní elektroměry:** dvě fotky a dva stavy, T1 / 1.8.1 a T2 / 1.8.2 (označení podle
  typu elektroměru). Doplněno 14. 12. 2026.
- Fyzicky má T1 i T2 každý elektroměr. U těch bez nízkého tarifu je na T2 malé neměnné číslo
  ze zkoušek, které se zanedbává, takže T2 se nevyžaduje. **Většina elektroměrů = jen T1**,
  dvoutarifní se označí v Excelu (Tarify = 2).
- **Tabulku měřidel bude připravovat Claude** (viz zadání níže).
- **Bez čtení stavu z fotky** (žádné OCR). Zápis stavu je **čistě dobrovolný**, na jedno
  ťuknutí navíc.
- **Data v mobilu**, jednou za čas „vyklopit“ / poslat fotky e-mailem, klidně na ťuknutí.
- **Záměny měřidel** jsou vzácné (cca 1 z 50). Řeší se opakovanou návštěvou, žádné
  složité kontroly (QR apod.) nejsou potřeba.
- **Co nejlevnější a nejjednodušší** řešení na vyzkoušení. Cílem je nahradit papírové archy
  rozdělené podle druhu měřidla, kde se musí pokaždé dohledávat dům.
- Případná další vylepšení (až po vyzkoušení): sběr dat na server místo e-mailu,
  nativní aplikace přes Capacitor, čtení stavu z fotky.

---

## Zadání pro Clauda: příprava tabulky měřidel

Tento text lze vložit do konverzace s Claudem spolu s podklady (seznam domů a měřidel,
minulé odečty):

> Připrav tabulku Excel (.xlsx) pro aplikaci Odečty měřidel. První list se jmenuje „Měřidla“,
> první řádek je hlavička přesně v tomto pořadí:
> **Adresa | Měřidlo | Tarify | Umístění | Výrobní číslo | Poslední stav | Poslední stav T2 | Poznámka | Kolega | Info o domě | Typ objektu | Dálkový odečet**
>
> Pravidla:
> 1. Jeden řádek = jedno fyzické měřidlo. Jen měřidla bez dálkového odečtu (elektroměr režie
>    domu, elektroměr výtahu, hlavní vodoměr PVK, plynoměr kotelny, měřidla v malých domech).
>    Vodoměry a indikátory v bytech s dálkovým odečtem do tabulky nepatří.
> 2. **Adresa:** ulice, číslo, město, např. „Lipová 12, Praha 2“. Stejný dům vždy napsat stejně.
> 3. **Měřidlo:** název začíná druhem měřidla: „Elektroměr – společné prostory“,
>    „Elektroměr – výtah“, „Hlavní vodoměr PVK“, „Plynoměr – kotelna“. Podle slov elektro/vodo/plyn
>    aplikace volí ikonu a u elektroměrů tarif.
> 4. **Tarify:** prázdné = jeden tarif (u elektroměru se fotí jen T1 / 1.8.1, to je většina).
>    **2** = dvoutarifní elektroměr (fotí se T1 / 1.8.1 i T2 / 1.8.2).
> 5. **Umístění:** kde měřidlo je (sklep, strojovna výtahu, kotelna…), nepovinné.
> 6. **Výrobní číslo:** jako text, přesně podle podkladu (aby Excel neodstranil nuly na začátku
>    a nepřevedl dlouhá čísla na zápis s E+).
> 7. **Poslední stav:** stav z minulého odečtu (u elektroměru T1). **Poslední stav T2** vyplnit
>    jen u dvoutarifních. Nepovinné, slouží kolegovi ke kontrole.
> 8. **Poznámka:** krátké praktické info (např. „klíč u správce“), nepovinné.
> 9. **Kolega:** příjmení kolegy, který dům odečítá, všude napsané stejně. Každý kolega pak
>    v aplikaci uvidí jen své domy.
> 10. Řádky seřadit podle kolegy a pak podle trasy obchůzky (pořadí v tabulce = pořadí v aplikaci).
> 11. Žádné osobní údaje nájemníků (jména, telefony).
> 12. Na konci vypiš kontrolu: počet domů a měřidel celkem a za každého kolegu, počet
>     dvoutarifních elektroměrů a řádky, kde něco chybí nebo je nejasné.
