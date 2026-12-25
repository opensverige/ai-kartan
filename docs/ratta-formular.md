# Formuläret Rätta eller ta bort

Sidan [karta.opensverige.se/ratta](https://karta.opensverige.se/ratta) tar emot rättelser och begäran om borttagning utan GitHub-konto och utan Discord. Det blir ett öppet ärende i det här repot, med samma rubriker, val och etiketter som ärendemallarna `rattelse.yml` och `borttagning.yml`. För den som granskar ser det ut som om någon hade fyllt i mallen på GitHub.

Organisationssidan länkar hit med posten vald: `/ratta?id=berget-ai`. Med `&lage=bort` är Ta bort valt från början.

Den som skickar får länken till ärendet direkt och följer det där. Vi har ingen e-postadress till hen.

## Så går ett ärende

1. Sidan prövar fälten medan man skriver, med samma regler som servern (`src/lib/rattaform.ts`).
2. Sidan skickar fälten till `/api/ratta` (`api/ratta.ts`, en funktion hos Vercel).
3. Funktionen prövar allt igen (`src/lib/rattaserver.ts`), slår upp posten i `data/organisationer/<id>.yaml` och skapar ärendet med samma GitHub-app som Lägg till.
4. Ärendet får etiketten `rättelse` eller `borttagning`. Inget flöde svarar i de ärendena, så en människa läser dem, som förut.

Ärendets rubrik får organisationens namn ur datan, aldrig ur formuläret. Sist i ärendet står raden Skickat utan konto. Den som skickade kan kanske inte svara, så fråga inget som väntar på svar. Svara ändå i ärendet: hen läser där.

## Skydd

Samma som för Lägg till, se [tips-formular.md](tips-formular.md#skydd), och dessutom:

- Id:t måste finnas på kartan. Annars skapas inget ärende.
- Personnummer, e-postadresser och telefonnummer stoppas i all fritext. Inget flöde tar bort dem efteråt, så servern är den enda spärren.
- Fritexten får behålla radbrytningar, men inte rubriker, linjer, kryssrutor, länkar, bilder, HTML eller kod. `@namn` och `#nummer` görs ofarliga, så att ingen får en avisering och inget annat ärende får en länk hit.
- Högst 20 ärenden per dygn, räknat i GitHub på raden Skickat utan konto. Ändras med `RATTA_DAGSTAK`. Taket är skilt från Lägg till, så att många tips aldrig stoppar en borttagning.

## Uppsättning

Inget nytt. Funktionen läser `TIPS_APP_ID` och `TIPS_APP_NYCKEL`, som redan finns hos Vercel för Lägg till. Utan dem svarar den 503, och sidan visar vägen via GitHub och Discord. `RATTA_DAGSTAK` behöver bara sättas för ett annat tak än 20.

Nycklarna finns bara för produktion. En förhandsversion svarar därför att formuläret är stängt, men prövar fälten och id:t som vanligt.

## Prova

Skicka en rättelse för en post med ett tydligt testinnehåll. Kontrollera att:

- sidan visar tacksidan med ärendets nummer och länk,
- ärendet har etiketten `rättelse` och står på appen,
- rubriken är Rättelse: och postens namn,
- `tips.yml` inte svarar i ärendet.

Stäng sedan testärendet.

## Ändra formuläret

Rubrikerna och valen måste vara desamma som i `.github/ISSUE_TEMPLATE/rattelse.yml` och `borttagning.yml`. De står i `src/lib/rattaform.ts`. Testerna i `src/lib/rattaform.test.mjs` jämför dem med mallarna och läser ett ifyllt ärende med samma läsare som flödena använder, så `npm test` säger till om de glider isär. Ändras en mall, ändra formuläret i samma pull request.
