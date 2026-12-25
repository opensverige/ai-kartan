// Serverfunktionen för formuläret "Rätta eller ta bort". Reglerna ligger i src/lib/rattaserver.ts
// och src/lib/rattaform.ts. Här kopplas de ihop med GitHub-appen och Vercel. Appen är densamma som
// för Lägg till, men taket per dygn är eget, så att många tips aldrig stoppar en borttagning.
// Miljövariabler, satta i Vercel och aldrig i repot:
//   TIPS_APP_ID      appens id
//   TIPS_APP_NYCKEL  appens privata nyckel (PEM, eller PEM kodad med base64)
//   RATTA_DAGSTAK    högst så många ärenden från formuläret per dygn, standard 20
// Utan appens uppgifter är formuläret stängt och svarar 503, och sidan visar vägen via GitHub.

import { tillatnaUrsprung } from '../src/lib/fraga/datakalla.ts';
import { skapaGithub } from '../src/lib/githubapp.ts';
import { RATTAFRAS } from '../src/lib/rattaform.ts';
import { orgnamnUrData, skapaRattahanterare, STANDARD_RATTATAK } from '../src/lib/rattaserver.ts';
import { lasDagstak } from '../src/lib/tipsserver.ts';

const REPO = 'opensverige/ai-kartan';
const idag = (): string => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date());

const github =
  process.env.TIPS_APP_ID && process.env.TIPS_APP_NYCKEL
    ? skapaGithub({ appId: process.env.TIPS_APP_ID, nyckel: process.env.TIPS_APP_NYCKEL, repo: REPO })
    : null;

const hanterare = skapaRattahanterare({
  ursprung: tillatnaUrsprung(process.env),
  orgnamn: (id) => orgnamnUrData(id),
  skapa: github ? (titel, kropp, etiketter) => github.skapaArende(titel, kropp, etiketter) : null,
  antalIdag: github ? () => github.rakna(RATTAFRAS, idag()) : null,
  dagstak: lasDagstak(process.env.RATTA_DAGSTAK, STANDARD_RATTATAK),
  nu: Date.now,
  // Bara utfall och tid. Aldrig fälten eller adressen.
  logga: (rad) => console.log(JSON.stringify({ ratta: rad.utfall, ms: rad.ms })),
});

export function POST(request: Request): Promise<Response> {
  return hanterare(request);
}
