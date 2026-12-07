// Serverfunktionen för formuläret "Lägg till en organisation". Reglerna ligger i
// src/lib/tipsserver.ts och src/lib/tipsform.ts. Här kopplas de ihop med GitHub-appen och Vercel.
// Miljövariabler, satta i Vercel och aldrig i repot:
//   TIPS_APP_ID      appens id
//   TIPS_APP_NYCKEL  appens privata nyckel (PEM, eller PEM kodad med base64)
//   TIPS_DAGSTAK     högst så många ärenden från formuläret per dygn, standard 40
// Utan appens uppgifter är formuläret stängt och svarar 503, och sidan visar vägen via GitHub.

import { tillatnaUrsprung } from '../src/lib/fraga/datakalla.ts';
import { skapaGithub } from '../src/lib/githubapp.ts';
import { FORMULARFRAS } from '../src/lib/tipsform.ts';
import { lasDagstak, skapaTipshanterare } from '../src/lib/tipsserver.ts';

const REPO = 'opensverige/ai-kartan';
const idag = (): string => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date());

const github =
  process.env.TIPS_APP_ID && process.env.TIPS_APP_NYCKEL
    ? skapaGithub({ appId: process.env.TIPS_APP_ID, nyckel: process.env.TIPS_APP_NYCKEL, repo: REPO })
    : null;

const hanterare = skapaTipshanterare({
  ursprung: tillatnaUrsprung(process.env),
  skapa: github ? (titel, kropp) => github.skapaArende(titel, kropp, ['tips']) : null,
  antalIdag: github ? () => github.rakna(FORMULARFRAS, idag()) : null,
  dagstak: lasDagstak(process.env.TIPS_DAGSTAK),
  nu: Date.now,
  // Bara utfall och tid. Aldrig fälten eller adressen.
  logga: (rad) => console.log(JSON.stringify({ tips: rad.utfall, ms: rad.ms })),
});

export function POST(request: Request): Promise<Response> {
  return hanterare(request);
}
