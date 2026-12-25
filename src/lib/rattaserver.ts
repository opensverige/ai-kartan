// Tar emot formuläret "Rätta eller ta bort" och skapar ett ärende. Skydden är desamma som för
// Lägg till (tipsserver.ts). Det som tillkommer: id:t måste finnas på kartan, och ärendets rubrik
// får organisationens namn ur datan, aldrig ur formuläret. Kopplingen till GitHub och Vercel ligger
// i api/ratta.ts. Tester: rattaserver.test.mjs.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import type { Arende } from './githubapp.ts';
import { arendetext, arendetitel, arId, ETIKETT, OKAND_ORG, rensaRatta, valideraRatta, type Rattafalt } from './rattaform.ts';
import { skapaFormularhanterare, type Utfall } from './tipsserver.ts';

/** Ärenden per dygn från formuläret, om RATTA_DAGSTAK inte säger annat. Eget tak, skilt från Lägg till. */
export const STANDARD_RATTATAK = 20;
/** Fritexten får vara längre än i Lägg till. Tre fält fulla med å, ä och ö ryms. */
export const RATTA_MAX_KROPP = 16384;

export interface Rattadelar {
  ursprung: readonly string[];
  /** Namnet på organisationen med id:t, eller null om den inte finns på kartan. */
  orgnamn: (id: string) => Promise<string | null>;
  /** Skapar ärendet. Null när appen inte är uppsatt: då är formuläret stängt. */
  skapa: ((titel: string, kropp: string, etiketter: string[]) => Promise<Arende>) | null;
  antalIdag: (() => Promise<number>) | null;
  dagstak: number;
  nu: () => number;
  logga: (rad: { utfall: Utfall; ms: number }) => void;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Fälten ur anropet, bara strängar och en sanningsflagga. Ett okänt läge blir Rätta. */
export function lasRattafalt(v: unknown): Rattafalt {
  const o = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
  return {
    lage: o.lage === 'bort' ? 'bort' : 'ratta',
    id: text(o.id),
    falt: text(o.falt),
    nuvarande: text(o.nuvarande),
    korrekt: text(o.korrekt),
    kalla: text(o.kalla),
    roll: text(o.roll),
    skal: text(o.skal),
    kommentar: text(o.kommentar),
    bekraftar: o.bekraftar === true,
  };
}

/**
 * Namnet ur data/organisationer/<id>.yaml. Filnamnet är id:t, och id:t prövas först, så att
 * ingen annan fil kan läsas. Vercel tar med filerna via includeFiles i vercel.json.
 */
export async function orgnamnUrData(id: string, rot: string = process.cwd()): Promise<string | null> {
  if (!arId(id)) return null;
  try {
    const post = parse(await readFile(join(rot, 'data', 'organisationer', `${id}.yaml`), 'utf8')) as {
      id?: unknown;
      name?: { value?: unknown };
    } | null;
    const namn = post?.name?.value;
    return post?.id === id && typeof namn === 'string' && namn.trim() ? namn.trim() : null;
  } catch {
    return null;
  }
}

export function skapaRattahanterare(d: Rattadelar): (req: Request) => Promise<Response> {
  const { skapa } = d;
  return skapaFormularhanterare({
    ursprung: d.ursprung,
    antalIdag: d.antalIdag,
    dagstak: d.dagstak,
    maxKropp: RATTA_MAX_KROPP,
    nu: d.nu,
    logga: d.logga,
    prova: async (v) => {
      const falt = lasRattafalt(v);
      const fel = valideraRatta(falt);
      const namn = fel.id ? null : await d.orgnamn(falt.id.trim());
      if (!fel.id && !namn) fel.id = OKAND_ORG;
      if (Object.keys(fel).length || !namn) return { fel };
      const rensad = rensaRatta(falt);
      return { arende: { titel: arendetitel(rensad.lage, namn), text: arendetext(rensad), etiketter: [ETIKETT[rensad.lage]] } };
    },
    skapa: skapa ? (nytt) => skapa(nytt.titel, nytt.text, nytt.etiketter) : null,
  });
}
