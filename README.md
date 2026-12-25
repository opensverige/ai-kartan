<div align="center">

# AI-kartan

**Tech Embassy – Sveriges öppna AI-karta.** Alla som bygger AI i Sverige, inte bara de som en kommitté har godkänt.

[![Kod: AGPL-3.0](https://img.shields.io/badge/kod-AGPL--3.0-2d492d?style=flat-square)](LICENSE)
[![Data: CC BY 4.0](https://img.shields.io/badge/data-CC%20BY%204.0-2d492d?style=flat-square)](LICENSE-DATA)
[![Validera data och bygg](https://github.com/opensverige/ai-kartan/actions/workflows/validera.yml/badge.svg)](https://github.com/opensverige/ai-kartan/actions/workflows/validera.yml)
[![Discord](https://img.shields.io/discord/1466847548864987289?label=Discord&logo=discord&logoColor=white&color=b72c07&style=flat-square)](https://discord.gg/ZbV4qB34um)

</div>

---

Kartor över svensk AI är ofta kurerade: man ansöker och en grupp väljer. Den här kartan gör ett annat val. Tre kriterier avgör, och vem som helst kan föreslå en organisation. Enskilda firmor tas inte emot än, se [kriterierna](kriterier.md).

**Varje uppgift har källa, datum och status.** Inget rankas, och ingen kan köpa en plats. Koden och datan är öppna, och vem som helst kan lägga till sig själv med en pull request. Byggt av [OpenSverige](https://opensverige.se), med samma metod som [infra.opensverige.se](https://infra.opensverige.se). Oberoende och inte statlig.

→ **Sajten:** [karta.opensverige.se](https://karta.opensverige.se)<br>
→ **Lägg till en organisation:** [formuläret på sajten](https://karta.opensverige.se/lagg-till), inget konto behövs · [via GitHub](https://github.com/opensverige/ai-kartan/issues/new?template=1-lagg-till.yml) · [kriterierna](kriterier.md)<br>
→ **Rätta eller ta bort:** [formuläret på sajten](https://karta.opensverige.se/ratta), inget konto behövs · [via GitHub](https://github.com/opensverige/ai-kartan/issues/new/choose)<br>
→ **Diskutera:** [Discord](https://discord.gg/ZbV4qB34um)

## Principer

Allt ärvs från infra. Bryter en funktion mot en princip, stryks funktionen.

1. **Källa och datum på varje uppgift.** Varje fält har status: `confirmed` (bekräftad), `claimed` (egen uppgift), `planned` (planerad) eller `unknown` (okänd).
2. **Organisationer är källor, aldrig författare.** De kan skicka in uppgifter, men posten ägs av kartan och märks som egen uppgift.
3. **Ingen rankning, inga rekommendationer.** Kartan visar vad som finns, inte vad som är bäst.
4. **Inga betalplatser.**
5. **Öppen kod, öppen data.**
6. **Historiken är vallgraven.** Varje ändring loggas publikt, byggt ur git.
7. **Färskhet bevakas automatiskt.** Larm efter 10 dagar utan ändring och 180 dagar utan omkontroll.
8. **Inga mörka mönster.**
9. **Ordval.** Karta eller översikt, inte register.

## Det här repot

Git-repot är sanningen. Sajten, nedladdningarna och ändringshistoriken byggs från det och kan alltid återskapas.

```
data/organisationer/   en YAML-fil per organisation – den kanoniska datan
data/taxonomi/         organisationstyper, erbjuder, områden, statusar, källtyper
data/geo/              kommuner och län med koder och mittpunkter (CC0), land och vatten (ODbL)
data/gemenskap/        antal medlemmar i OpenSverige per region, inga personer
data/MALL.yaml         mall för en ny post, med kommentarer
schema/                JSON Schema för en post
scripts/               validering, ändringshistorik, färskhet, länkkoll, import
src/                   Astro-sajten: karta, lista, organisationssidor, platssidor, API
history/               changelog.json (genereras ur git) och bygglogg.json
.github/               CI, färskhetslarm, ärendemallar, ärende-till-PR
kriterier.md           de tre kriterierna för att vara med
```

### En post

```yaml
id: exempelbolaget
name:
  value: Exempelbolaget
  status: claimed
  source_url: https://exempelbolaget.se
  source_type: own_site
  verified_at: 2026-10-04
org_number:
  value: "556000-0000"
  status: confirmed
  source_url: https://www.allabolag.se/5560000000
  source_type: third_party
  verified_at: 2026-10-04
kommun:
  value: "0180"
  status: confirmed
  source_url: https://www.allabolag.se/5560000000
  source_type: third_party
  verified_at: 2026-10-04
evidence:
  - url: https://github.com/exempelbolaget/svensk-llm
    kind: repo
    verified_at: 2026-10-04
```

Hela mallen: [data/MALL.yaml](data/MALL.yaml). Schemat: [schema/organisation.schema.json](schema/organisation.schema.json). Egen webbplats ger högst `claimed`; bara register, myndighet, oberoende tredje part och akademiska källor ger `confirmed`. Regeln ligger i [scripts/validera.mjs](scripts/validera.mjs) och stoppar en PR som bryter mot den. Schemat saknar fält för kontaktpersoner, anställda och e-post, och valideringen stoppar personuppgifter.

## Bygga lokalt

Kräver Node 22.

```bash
npm ci
npm run dev          # http://localhost:4321
npm run validera     # schema, regler, personuppgifter
npm run build        # validerar och bygger till dist/
```

| Skript | Gör |
|---|---|
| `npm run validera` | Validerar varje fil i `data/organisationer` mot schemat och kartans regler. Exit 1 vid fel. |
| `npm run andringar` | Bygger `history/changelog.json` ur git-historiken: varje ändrat fält med datum. |
| `npm run farskhet` | Färskhetsrapport. Exit 1 när loggen stått still i 10 dagar eller en post gått 180 dagar utan kontroll. |
| `npm run lankkoll` | Kontrollerar att alla länkar i datan svarar. `--andrade main --strikt` för PR-kontroll. |
| `npm run prova:fraga` | Mäter Fråga kartan mot `scripts/fragefall.json`. Utan nyckel körs bara reservvägen. |
| `npm run importera:infra` | Importerar svenska leverantörer från infra.opensverige.se som typen `infrastruktur`. |
| `node scripts/ny-organisation.mjs --fil arende.md` | Gör det långa ärendeformuläret till en YAML-fil. |
| `node scripts/tips.mjs --fil arende.md` | Läser det korta formuläret och skriver svaret som boten ger i ärendet. |
| `npm test` | Kör testerna för intaget av nya organisationer och för nedladdningen av ett urval. |

Miljövariabler vid bygge: `SITE_URL` (standard `https://karta.opensverige.se`) och `BASE_PATH` (standard `/`). `PUBLIC_PIXELKARTA_URL` slår på pixelkartan, se nedan.

## Pixelkartan

Stockholm, Göteborg och Malmö finns ritade som pixelstäder. De visas i sajtens egen karta: långt ute som små öar, och när man zoomar in lutar sig kartan och staden syns i full skärpa, med organisationerna kvar ovanpå. Koden ligger i `src/lib/pixelkarta/`.

Pixelkartan är avstängd om inte `PUBLIC_PIXELKARTA_URL` är satt vid bygget. Värdet är adressen till bildtjänsten som lämnar ut kartbilderna, fram till och med versionen. Utan det byggs ingenting av pixelkartan in, och sajten är den vanliga kartan. Svarar bildtjänsten inte är sajten också den vanliga kartan. Besökaren kan själv slå av pixelkartan med en knapp på kartan.

I en pixelstad står organisationerna så här: den som har en exakt adress står vid sitt hus, och väljs den ritas huset ut i färg medan staden runt det tonas ner. Ett tryck till på samma prick, eller ett tryck på kartan utanför huset, släpper valet och visar kartan som vanligt igen. Den som saknar exakt adress flyter i vattnet, som en kontur med en ring under. I kommunens rutnät skulle den hamna på ett hus, och på en karta där varje hus syns läses en prick som just det huset. Utanför pixelstäderna, och när pixelkartan är av, står alla som förut. Platserna i vattnet och husens former kommer från bildtjänsten, inte från repot.

Den som flyter i vattnet får en knuff i sin detaljvy: en liten bild av ett tänt hus, hur många i staden som har sitt hus tänt, och knappen ”Tänd ert hus”, som leder rakt till rättelseformuläret med organisationen och fältet för adress ifyllda. Bilden kommer från bildtjänsten. Knuffen visas inte utanför pixelstäderna eller när pixelkartan är av.

Medan pixelkartan är på står ett märke i kartan: ”Skapad av Gustaf Baltsar Garnow”, med länk till headless.design. Över hela landet, där städerna bara syns som öar, står också frågan ”Vill du se din stad i pixlar? Hör av dig.” under namnet. Märket står nere till vänster i kartan, och uppe till höger i telefon. Samma namn står i raden med kartans källor.

Inne i en pixelstad rör sig staden: bilar, taxibilar, skåpbilar, bussar och lastbilar på vägnätet, tåg, tunnelbana och spårvagnar på sina spår, färjor på sina linjer, småbåtar på öppet vatten och fågelflockar över taken, och träden och vattnet rör sig. Över staden driver luftballonger med vinden, och då och då drar ett litet flygplan en banderoll över rutan. Ett tryck på en ballong får den att elda och stiga. Ballongerna är bilder från bildtjänsten när den har några (`figures` i `karta.json`), och ritas annars i kod. Allt ritas i kod (`src/lib/pixelkarta/liv.ts`, `liv-pixlar.ts` och `liv-luft.ts`) på en duk under kartbilden, i skala med kartan, och syns först när kartan är inzoomad så långt att det går att se. Fordon och båtar ritas i tre led, med tak, sidor, fönster och lyktor, och i stadens färger: röda och blå bussar i Stockholm, blå i Göteborg och gröna i Malmö, vita spårvagnar med blått i Göteborg och lila pågatåg i Malmö. Ett fordon ska gå att följa med blicken: underlagets uppgift om vad som syns bakom hus och under broar jämnas ut när nätet läses, trafiken hålls till de gator som syns, och en bil som kommer till en återvändsgata vänder i stället för att försvinna. Näten det rör sig på kommer från bildtjänsten (underlag: OpenStreetMap) och hämtas först då. Koden hämtas först när en stad öppnas. Rörelsen står still utanför pixelstäderna, när pixelkartan är av och för den som har bett om mindre rörelse i sitt system, och den drar själv ner på mängden om datorn inte håller takten.

Kartbilderna ligger inte i repot. Bildtjänsten svarar bara sajten själv, så ett eget bygge med adressen satt visar den vanliga kartan.

## Fråga kartan

Kartsidan börjar med ett fält där man frågar med egna ord. Svaret kommer ur kartans data, och en öppen modell hos Berget AI gör om frågan till kartans filter. Koden ligger i `src/lib/fraga/`, gränssnittet i `src/components/Fraga.astro` och serverfunktionen i `api/fraga.ts`. Designen står i `docs/superpowers/specs/2026-10-19-fraga-kartan-design.md`.

Nyckeln ligger i `.env` som `FRAGA_API_NYCKEL`, och i Vercel som miljövariabel. Den committas aldrig.

`npm run build && npm run prova:fraga` mäter modellerna.

Brytaren är en regel i Vercels brandvägg som nekar `/api/fraga`. Webbläsaren använder då reservvägen.

Taktbegränsningen är en regel i Vercels brandvägg: `/api/fraga`, 10 anrop per 60 s och IP.

När krediterna är slut pausar vakten modellen i 15 minuter, och besökarna får raden "AI-tolkningen är pausad just nu".

Reserven är Nebius. Svarar inte Berget, för att krediten är slut, nyckeln är fel eller tjänsten är nere, går frågan dit i stället. Den slås på av `FRAGA_RESERV_NYCKEL`. Modellen är `google/gemma-3-27b-it` och adressen `https://api.tokenfactory.nebius.com/v1`, om inte `FRAGA_RESERV_MODELL` och `FRAGA_RESERV_BAS` säger annat. Nollagring (Zero Data Retention) ska vara påslagen i Nebius konsol.

Dagstaket är 500 frågor till modellen per dygn och serverinstans, eller det tal som står i `FRAGA_DAGSTAK`. När det är nått svarar sökningen utan modell till midnatt, med samma rad om att AI-tolkningen är pausad. Den förbetalda krediten hos Berget och Nebius är det hårda taket.

## Bidra

Enklast är [formuläret på sajten](https://karta.opensverige.se/lagg-till). Det kräver inget konto, och tipset blir ett öppet ärende som du följer via en länk. Du kan också skriva i [Discord](https://discord.gg/ZbV4qB34um). Den som hellre använder GitHub har tre vägar, och ingen kräver att du frågar om lov:

1. **Formulär.** [Lägg till en organisation](https://github.com/opensverige/ai-kartan/issues/new?template=1-lagg-till.yml) med tre fält: namn, webbplats och en länk till något ni byggt med AI. Vi skriver posten. Den som vill skriva allt själv använder [det långa formuläret](https://github.com/opensverige/ai-kartan/issues/new?template=ny-organisation.yml), som blir en pull request automatiskt.
2. **Pull request.** Kopiera `data/MALL.yaml` till `data/organisationer/<id>.yaml` direkt i GitHubs webbgränssnitt. CI validerar.
3. **Rättelse eller borttagning.** [Ärendemallar](https://github.com/opensverige/ai-kartan/issues/new/choose), eller [formuläret på sajten](https://karta.opensverige.se/ratta) utan konto. Svar inom 14 dagar.

Läs [CONTRIBUTING.md](CONTRIBUTING.md), [kriterier.md](kriterier.md) och [OpenSveriges manifest](https://github.com/opensverige/.github/blob/main/manifesto.md). AI-agenter som jobbar i repot läser [CLAUDE.md](CLAUDE.md).

## Data och API

Allt publiceras av sajten vid bygge:

- `/api/data.json` – allt, med källa och status per fält
- `/api/data/<id>.json` – en organisation med sin ändringshistorik
- `/api/data.csv`, `/api/data.geojson`
- `/api/andringar.json`, `/api/status.json`
- `/llms.txt`, `/llms-full.txt`, `/feed.xml`

Citera med status och datum: *OpenSverige AI-kartan, ”Organisation”, hämtad ÅÅÅÅ-MM-DD, https://karta.opensverige.se/organisation/id. Data: CC BY 4.0.*

## Licens

- **Kod:** [AGPL-3.0](LICENSE).
- **Data:** [CC BY 4.0](LICENSE-DATA) med attribution ”OpenSverige AI-kartan, karta.opensverige.se”. Enskilda fakta är fria. Uppgifter om enskilda firmor är personuppgifter och omfattas inte av licensen som sådana.
- Kartunderlag: © OpenFreeMap, © OpenMapTiles, data från OpenStreetMap-bidragsgivare. Gränser: geoBoundaries (CC0 / CC BY 3.0). Typsnitt: SIL OFL.
- **Pixelkartans bilder** ingår inte i repot och omfattas varken av AGPL eller CC BY. De är gjorda av Gustaf Baltsar Garnow och får inte kopieras eller återanvändas utan hans tillstånd. Underlag: Google Photorealistic 3D Tiles och OpenStreetMap. Koden som visar dem är AGPL som resten.

---

*opensverige, ideell förening (org.nr 802557-3422). Vi tar inte emot pengar för att driva någons agenda.*
