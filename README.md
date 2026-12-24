# Chatarchief

Eén HTML-bestand dat je eigen Snapchat-export ("My Data") opent als een doorbladerbaar archief: berichten, foto's, video's, spraakberichten en Memories, per persoon en op tijd. Alles blijft op je computer.

Niet verbonden aan of goedgekeurd door Snap Inc.

**Downloaden:** open [`chatarchief.html`](chatarchief.html) op deze pagina en klik rechtsboven op het downloadknopje (*Download raw file*). Dat ene bestand is de hele app; je hoeft niets te installeren.

*[English](#english) below.*

## 1. Je export aanvragen

1. Log in op [accounts.snapchat.com](https://accounts.snapchat.com) en kies **My Data**.
2. Zet aan: **Export JSON Files**, **Chat History**, **Export Chat Media**, **User Information** en **Export your Memories**.
3. Kies als periode **All Time** en verstuur de aanvraag.
4. Snapchat mailt je als de export klaar is. Dat kan enkele dagen duren.
5. Download **alle** zips. Een grote export bestaat uit meerdere delen: `mydata~123.zip`, `mydata~123-2.zip`, enzovoort.

Het eerste deel (zonder `-2`, `-3` ...) mag niet ontbreken: daar zitten meestal de JSON-bestanden met de berichten en namen in. Zonder JSON zie je wel foto's en video's, maar niet van wie ze zijn.

## 2. De app gebruiken

1. Dubbelklik op het gedownloade bestand `chatarchief.html`. Internet is niet nodig.
2. Sleep alle zips tegelijk in het vak, of klik op **Kies zips**. Pak ze liever niet uit: in de zips staan de juiste tijden, en die gaan bij het uitpakken soms verloren. Een uitgepakte map werkt wel, via **Kies map**.
3. Na het inlezen zie je hoeveel er gevonden en gekoppeld is. Klik op **Bekijk chats**.

Rechts in een gesprek, in de fotorasters en in Memories staat een schuif. Sleep eraan om snel door de jaren te gaan; de datum staat dan groot in beeld.

Nog geen export? Klik op **Bekijk voorbeeld** voor verzonnen gesprekken.

### Hoe zeker is een koppeling?

| Aanduiding | Betekenis |
| --- | --- |
| Zeker | Het ID in het bericht staat in de bestandsnaam. |
| Bijna zeker | De tijd van het bestand is op de seconde gelijk aan die van precies één bericht. |
| Waarschijnlijk | Op die dag past het bestand maar bij één gesprek. Dit staat er altijd bij. |
| Niet gekoppeld | Er is geen betrouwbare aanwijzing. De app gokt niet, maar je kunt het bestand zelf koppelen. |

Eigen koppelingen en namen bewaart de browser op deze computer. Via **Koppelingen en namen** sla je ze op als bestand, bijvoorbeeld voor een andere computer.

### Privacy

- De pagina kan geen verbinding maken met internet: een Content Security Policy in het bestand blokkeert dat. Links als "Download Link" in de export worden nooit gevolgd. Alleen de link naar accounts.snapchat.com op het startscherm gaat naar buiten, en alleen als je erop klikt.
- Je export wordt alleen gelezen, nooit veranderd.
- De browser bewaart alleen je eigen koppelingen, namen en taalkeuze. In die koppelingen staan bestandsnamen, geen foto's of berichten.

### Beperkingen

- Getest in Microsoft Edge op Windows. Chrome gebruikt dezelfde techniek; Firefox en Safari zijn niet getest.
- Sommige video's (HEVC) speelt niet elke browser af. Je kunt ze dan wel opslaan.
- Snaps die niet in de export zitten, kan de app niet terughalen.

## 3. Zelf bouwen

Nodig: [Node.js](https://nodejs.org) 24 of nieuwer.

```sh
npm install
npm run build      # maakt dist/chatarchief.html
npm run dev        # ontwikkelen, met live herladen
npm run release    # bouwt en vernieuwt chatarchief.html in de hoofdmap
```

Testen, met uitsluitend verzonnen data:

```sh
npm run typecheck
npm test                              # onderdelen
npm run build && npm run test:e2e     # het gebouwde bestand, in Microsoft Edge
npm run testdata                      # verzonnen export in testdata/ om zelf te proberen
```

| Map | Inhoud |
| --- | --- |
| `src/core/` | Inlezen, koppelen, zoeken en tijden, los van het scherm |
| `src/ui/` | De schermen |
| `src/example/` | Het ingebouwde voorbeeld |
| `src/i18n.ts` | Alle teksten, Nederlands en Engels |
| `tests/`, `scripts/` | Tests en de generator van testdata |

Zet nooit een echte export in deze map; `.gitignore` houdt `mydata*`, `*.zip` en `/prive/` voor de zekerheid buiten git. Deel ook in een foutmelding op GitHub geen berichten, foto's, namen of bestandsnamen uit je export.

## Licentie

[MIT](LICENSE). Gebruikt: [zip.js](https://github.com/gildas-lormeau/zip.js) (BSD-3-Clause) en het lettertype [Figtree](https://github.com/erikdkennedy/figtree) (SIL Open Font License 1.1). De licentieteksten staan in de app onder **Over**.

## English

Chat archive is a single HTML file that opens your own Snapchat "My Data" export as a browsable archive. It works offline and nothing leaves your computer. Not affiliated with or endorsed by Snap Inc.

**Download:** open [`chatarchief.html`](chatarchief.html) on this page and click *Download raw file*. That single file is the whole app, there is nothing to install.

1. **Request your export** at accounts.snapchat.com under My Data. Turn on Export JSON Files, Chat History, Export Chat Media, User Information and Export your Memories, and choose All Time. Download every zip once Snapchat emails you.
2. **Open it**: double-click the downloaded `chatarchief.html` and drop all zips on the page at once. There is no need to unpack them. Drag the slider on the right of a conversation or Memories to move through the years, with the date shown large. The language follows your browser and can be switched at the bottom of the start screen.
3. **Build it** with Node.js 24 or later: `npm install`, then `npm run build` (output in `dist/`). Tests: `npm test` and `npm run test:e2e` (needs Microsoft Edge).

Every photo or video shows how sure its link to a conversation is. Files without a reliable clue are listed under "Not matched" instead of being guessed. Tested in Microsoft Edge on Windows only.

Please never post messages, photos, names or file names from your export in a GitHub issue. Licensed under [MIT](LICENSE).
