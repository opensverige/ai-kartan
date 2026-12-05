# Formuläret Lägg till en organisation

Sidan [karta.opensverige.se/lagg-till](https://karta.opensverige.se/lagg-till) tar emot tips utan GitHub-konto och utan Discord. Tipset blir ett öppet ärende i det här repot, med samma rubriker som ärendemallen `1-lagg-till.yml`. Därför tar `tips.yml` hand om det precis som om någon hade fyllt i mallen på GitHub: svarar i ärendet, säger till om organisationen redan finns och tar bort nummer som ser ut som personnummer.

Den som tipsar får länken till ärendet direkt och följer det där. Vi har ingen e-postadress till hen.

## Så går ett tips

1. Sidan prövar fälten medan man skriver, med samma regler som servern (`src/lib/tipsform.ts`).
2. Sidan skickar fälten till `/api/tips` (`api/tips.ts`, en funktion hos Vercel).
3. Funktionen prövar allt igen (`src/lib/tipsserver.ts`) och skapar ärendet med en GitHub-app (`src/lib/githubapp.ts`).
4. Ärendet får etiketten `tips`, och `tips.yml` svarar inom några minuter.

Ärendet står på appen, till exempel `opensverige-kartan[bot]`, inte på den som tipsade. Sist i ärendet står att det kom via formuläret. Boten känner igen den raden och ber då aldrig om något som kräver ett konto, som att redigera ärendet eller skriva en kommentar.

## Skydd

- Bara anrop från kartans egna adresser tas emot, och högst 4 kB.
- Ett dolt fält och en lägsta tid stoppar enkla robotar.
- Högst 5 tips i timmen från samma IP-adress, räknat i minnet hos varje serverinstans. Adressen sparas aldrig.
- Högst 40 tips per dygn från formuläret, räknat i GitHub. Ändras med `TIPS_DAGSTAK`.
- Något som ser ut som ett personnummer stoppas, i namnet, adressen och organisationsnumret. Kryssar man i enskild firma skickas varken adress eller nummer.
- `@namn` görs ofarligt, så att ingen på GitHub får en avisering. Länkar tas bara emot som http eller https.
- Loggen hos Vercel får bara utfall och tid, aldrig fälten.

Appens token gäller bara ärenden i det här repot, även om appen skulle få fler rättigheter senare.

## Sätta upp appen

Görs en gång, av någon som är ägare i organisationen opensverige. Nyckeln hamnar aldrig i repot eller i en chatt.

1. Öppna [github.com/organizations/opensverige/settings/apps/new](https://github.com/organizations/opensverige/settings/apps/new).
2. **GitHub App name:** till exempel `OpenSverige Kartan`. Namnet syns som författare på ärendena.
3. **Homepage URL:** `https://karta.opensverige.se`.
4. **Webhook:** bocka ur Active. Appen tar inte emot något.
5. **Repository permissions:** Issues, Read and write. Inget annat. Metadata, Read-only, sätts av sig själv.
6. **Where can this GitHub App be installed:** Only on this account. Klicka Create GitHub App.
7. Skriv upp **App ID** överst på appens sida.
8. Längst ned: **Generate a private key**. En `.pem`-fil laddas ned.
9. I menyn till vänster: **Install App**, välj opensverige, **Only select repositories**, välj `ai-kartan`, Install.
10. I din egen terminal, i en mapp som är länkad till Vercel-projektet `opensverige-ai-kartan` (till exempel `AI-ECOSYSTEM-MAP/v1`):

    ```bash
    vercel env add TIPS_APP_ID production
    ```

    Klistra in appens id när den frågar. Sedan nyckeln, kodad på en rad så att inga radbrytningar går förlorade:

    ```bash
    base64 -i ~/Downloads/NAMN.pem | tr -d '\n' | vercel env add TIPS_APP_NYCKEL production
    ```

11. Radera `.pem`-filen från datorn. En ny nyckel kan alltid skapas i appen.
12. Driftsätt produktion på nytt, så att funktionen läser de nya värdena. En merge till main räcker, annars Redeploy på senaste driftsättningen hos Vercel.

## Prova

Skicka ett tips med ett namn som tydligt är ett test. Kontrollera att:

- sidan visar tacksidan med ärendets nummer och länk,
- ärendet har etiketten `tips` redan när det skapas, inte först när `tips.yml` har lagt till den (syns i ärendets händelser),
- ärendet står på appen,
- `tips.yml` svarar i ärendet inom några minuter, utan att be om en ändring eller en kommentar.

Stäng sedan testärendet.

## Stänga, byta nyckel

- **Stänga formuläret:** ta bort `TIPS_APP_ID` hos Vercel och driftsätt på nytt, eller stäng av appen (Suspend) under organisationens installerade appar. Funktionen svarar då 503, och sidan säger att formuläret inte tar emot tips just nu och visar vägen via GitHub och Discord. Det som skrivits ligger kvar i formuläret.
- **Byta nyckel:** skapa en ny nyckel i appen, byt `TIPS_APP_NYCKEL` som i steg 10, driftsätt, och radera sedan den gamla nyckeln i appen.

## Ändra formuläret

Rubrikerna i ärendet måste vara desamma som i `.github/ISSUE_TEMPLATE/1-lagg-till.yml`, eftersom `scripts/lib/tips.mjs` läser ärendet efter rubrik. De står i `RUBRIK` i `src/lib/tipsform.ts`. Testerna i `src/lib/tipsform.test.mjs` jämför dem med mallen och kör ett ifyllt formulär genom samma läsning som `tips.yml`, så `npm test` säger till om de glider isär.

Lokalt, utan appens uppgifter, svarar `/api/tips` 503. Sidans andra lägen går att prova genom att byta ut `fetch` i webbläsarens konsol.
