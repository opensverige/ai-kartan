// Tar emot formulären på sajten och skapar ett ärende. Formulären är öppna för vem som helst, och
// ärendet blir publikt, så allt prövas här igen: ursprung, storlek, fälten, en fälla för robotar och
// tak per adress och per dygn. skapaFormularhanterare gör det som är lika för alla formulär.
// skapaTipshanterare är "Lägg till en organisation", och rattaserver.ts är "Rätta eller ta bort".
// Kopplingen till GitHub och Vercel ligger i api/tips.ts och api/ratta.ts. Tester: tipsserver.test.mjs.

import { arendetext, arendetitel, rensa, valideraAlla, type Tipsfalt } from './tipsform.ts';
import type { Arende } from './githubapp.ts';

export const MAX_KROPP = 4096;
/** Kortare tid än så från att sidan visades till att formuläret skickades är en robot. */
export const MINSTA_MS = 2500;
/** Ärenden per adress och timme, räknat per serverinstans. */
export const PER_ADRESS = 5;
export const STANDARD_DAGSTAK = 40;

export type Utfall = 'skapat' | 'ogiltigt' | 'stoppat' | 'for-manga' | 'for-manga-idag' | 'stangt' | 'github' | 'ursprung' | 'format';

/** Ärendet som ett formulär vill skapa. */
export interface Nytt {
  titel: string;
  text: string;
  etiketter: string[];
}

/** Fälten prövade: ett fel per fält, eller ärendet. */
export type Provning = { fel: Partial<Record<string, string>> } | { arende: Nytt };

export interface Formulardelar {
  ursprung: readonly string[];
  /** Läser fälten ur anropet och prövar dem. */
  prova: (falt: unknown) => Promise<Provning>;
  /** Skapar ärendet. Null när appen inte är uppsatt: då är formuläret stängt. */
  skapa: ((nytt: Nytt) => Promise<Arende>) | null;
  /** Ärenden från formuläret sedan dygnets början. */
  antalIdag: (() => Promise<number>) | null;
  dagstak: number;
  /** Största anrop i byte. Standard är MAX_KROPP. */
  maxKropp?: number;
  nu: () => number;
  logga: (rad: { utfall: Utfall; ms: number }) => void;
}

export interface Tipsdelar {
  ursprung: readonly string[];
  /** Skapar ärendet. Null när appen inte är uppsatt: då är formuläret stängt. */
  skapa: ((titel: string, kropp: string) => Promise<Arende>) | null;
  /** Ärenden från formuläret sedan dygnets början. */
  antalIdag: (() => Promise<number>) | null;
  dagstak: number;
  nu: () => number;
  logga: (rad: { utfall: Utfall; ms: number }) => void;
}

export interface Tipssvar {
  nummer?: number;
  url?: string;
  fel?: Utfall;
  falt?: Partial<Record<string, string>>;
}

function json(status: number, kropp: Tipssvar): Response {
  return new Response(JSON.stringify(kropp), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Fälten ur anropet, bara strängar och en sanningsflagga. Allt annat blir tomt. */
export function lasFalt(v: unknown): Tipsfalt {
  const o = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
  return {
    namn: text(o.namn),
    webbplats: text(o.webbplats),
    belagg: text(o.belagg),
    adress: text(o.adress),
    orgnr: text(o.orgnr),
    enskild: o.enskild === true,
  };
}

/** Den första adressen i x-forwarded-for, som Vercel sätter. Används bara i minnet, för taket. */
function avsandare(req: Request): string {
  return (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'okand';
}

export function skapaFormularhanterare(d: Formulardelar): (req: Request) => Promise<Response> {
  // Tidpunkter per adress, den senaste timmen. Rensas vid varje anrop, sparas aldrig.
  const senaste = new Map<string, number[]>();

  return async (req) => {
    const start = d.nu();
    const svara = (status: number, kropp: Tipssvar, utfall: Utfall): Response => {
      d.logga({ utfall, ms: d.nu() - start });
      return json(status, kropp);
    };

    if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
    const ursprung = req.headers.get('origin');
    if (!ursprung || !d.ursprung.includes(ursprung)) return svara(403, { fel: 'ursprung' }, 'ursprung');
    if (!(req.headers.get('content-type') ?? '').includes('application/json')) return svara(415, { fel: 'format' }, 'format');
    const max = d.maxKropp ?? MAX_KROPP;
    if (Number(req.headers.get('content-length') ?? 0) > max) return svara(413, { fel: 'format' }, 'format');
    const radata = await req.text();
    if (new TextEncoder().encode(radata).length > max) return svara(413, { fel: 'format' }, 'format');

    let kropp: Record<string, unknown>;
    try {
      kropp = JSON.parse(radata) as Record<string, unknown>;
    } catch {
      return svara(400, { fel: 'format' }, 'format');
    }
    if (typeof kropp !== 'object' || kropp === null) return svara(400, { fel: 'format' }, 'format');

    // Fällan: ett fält som människor inte ser, och en lägsta tid. Robotar fyller i allt, och fort.
    if (text(kropp.hp) || typeof kropp.ms !== 'number' || kropp.ms < MINSTA_MS) return svara(400, { fel: 'stoppat' }, 'stoppat');

    const provning = await d.prova(kropp.falt);
    if ('fel' in provning) return svara(422, { fel: 'ogiltigt', falt: provning.fel }, 'ogiltigt');

    const nu = d.nu();
    for (const [adress, tider] of senaste) {
      const kvar = tider.filter((t) => nu - t < 60 * 60 * 1000);
      if (kvar.length) senaste.set(adress, kvar);
      else senaste.delete(adress);
    }
    const adress = avsandare(req);
    const tider = senaste.get(adress) ?? [];
    if (tider.length >= PER_ADRESS) return svara(429, { fel: 'for-manga' }, 'for-manga');

    if (!d.skapa) return svara(503, { fel: 'stangt' }, 'stangt');

    if (d.antalIdag) {
      try {
        if ((await d.antalIdag()) >= d.dagstak) return svara(429, { fel: 'for-manga-idag' }, 'for-manga-idag');
      } catch {
        // Går det inte att räkna går ärendet ändå: skapandet misslyckas av samma skäl om GitHub är nere.
      }
    }

    senaste.set(adress, [...tider, nu]);
    try {
      const arende = await d.skapa(provning.arende);
      return svara(201, { nummer: arende.nummer, url: arende.url }, 'skapat');
    } catch {
      return svara(502, { fel: 'github' }, 'github');
    }
  };
}

/** Formuläret "Lägg till en organisation". Etiketten sätts i api/tips.ts. */
export function skapaTipshanterare(d: Tipsdelar): (req: Request) => Promise<Response> {
  const { skapa } = d;
  return skapaFormularhanterare({
    ...d,
    prova: async (v) => {
      const falt = lasFalt(v);
      const fel = valideraAlla(falt);
      if (Object.keys(fel).length) return { fel };
      const rensad = rensa(falt);
      return { arende: { titel: arendetitel(rensad), text: arendetext(rensad), etiketter: ['tips'] } };
    },
    skapa: skapa ? (nytt) => skapa(nytt.titel, nytt.text) : null,
  });
}

/** Taket per dygn ur miljön. Ett ogiltigt värde ger standard. */
export function lasDagstak(varde: string | undefined, standard: number = STANDARD_DAGSTAK): number {
  const tal = Number(varde);
  return Number.isInteger(tal) && tal > 0 ? tal : standard;
}
