// Sök en adress i OpenStreetMaps sökning Nominatim. Kartans sökfält och ritsidan använder samma kod.
// Nominatims villkor tillåter inte sökning medan man skriver, så frågan går bara när man väljer
// adressen: en fråga per tryck. Webbläsaren skickar frågan själv, och sajtens Referer säger vem som
// frågar. Det står på /integritet. Adressen sparas ingenstans och hamnar aldrig i sidans adress.

import { normalisera } from './sok.ts';

export const NOMINATIM = 'https://nominatim.openstreetmap.org/search';

/** En träff, färdig att visa och flyga till. */
export interface Adresstraff {
  lat: number;
  lon: number;
  /** "Österlenvägen 29", eller bara gatan när numret saknas i OpenStreetMap. */
  namn: string;
  /** Orten och kommunen, till exempel "Sankt Olof, Simrishamns kommun". */
  under: string;
  /** Sant när träffen är själva huset, inte bara gatan eller orten. */
  hus: boolean;
}

/** Svaret på en sökning: `ok` är falskt när sökningen inte svarade alls. */
export interface Adresssvar {
  ok: boolean;
  traffar: Adresstraff[];
}

/** Ord som börjar en fråga. Då är det en fråga, även om ett husnummer står i den. */
const FRAGEBORJAN = /^(vad|vem|vilka|vilken|vilket|var|vart|hur|varfor|nar|finns|kan|visa|hitta|what|who|which|where|how|show|find)\s/;
/**
 * Hur ett gatunamn slutar, normaliserat. Ordet före numret måste sluta så. Annars blir "AI Act 2024"
 * och "AI-bolag med 50 anställda" adresser. En ovanlig gata som missas går till Fråga AI, som förut.
 */
const GATUSLUT = [
  'gatan', 'gata', 'vagen', 'vag', 'grand', 'granden', 'stig', 'stigen', 'backe', 'backen', 'alle', 'allen',
  'torg', 'torget', 'plan', 'planen', 'plats', 'platsen', 'led', 'leden', 'gang', 'gangen', 'kaj', 'kajen',
  'bro', 'bron', 'strand', 'stranden', 'park', 'parken', 'hagen', 'liden', 'ringen', 'slingan', 'promenaden', 'esplanaden',
].join('|');
/** En gata, ett husnummer med eller utan bokstav, och kanske en ort efter: "Storgatan 3B, Lund". */
const GATA_NUMMER = new RegExp(`^\\p{L}[\\p{L}.:'\\- ]*(?:${GATUSLUT})\\.? \\d{1,4} ?[a-z]?(?:[ ,]+\\p{L}[\\p{L}.'\\- ]*)?$`, 'u');
/** Ett postnummer, med eller utan mellanslag och ort: "272 31" eller "27231 Simrishamn". */
const POSTNUMMER = /^\d{3} ?\d{2}(?:[ ,]+\p{L}[\p{L}.'\- ]*)?$/u;

/** Sant när texten ser ut som en gatuadress eller ett postnummer, och inte som en fråga. */
export function arAdress(text: string): boolean {
  const t = text.trim();
  if (!t || t.endsWith('?') || t.length > 80) return false;
  const n = normalisera(t).replace(/\s+/g, ' ');
  if (FRAGEBORJAN.test(n)) return false;
  return GATA_NUMMER.test(n) || POSTNUMMER.test(n);
}

/** Adressen till Nominatim, bara i Sverige. */
export function adressUrl(q: string, antal: number): string {
  const p = new URLSearchParams({ q: q.trim(), format: 'jsonv2', addressdetails: '1', limit: String(antal), countrycodes: 'se' });
  return `${NOMINATIM}?${p}`;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Läser Nominatims svar fält för fält. Det som inte går att läsa hoppas över, och samma plats visas en gång. */
export function tolkaTraffar(data: unknown): Adresstraff[] {
  if (!Array.isArray(data)) return [];
  const sett = new Set<string>();
  const ut: Adresstraff[] = [];
  for (const rad of data) {
    if (!rad || typeof rad !== 'object') continue;
    const r = rad as Record<string, unknown>;
    const lat = Number(r.lat);
    const lon = Number(r.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || typeof r.lat !== 'string' || typeof r.lon !== 'string') continue;
    const a = (r.address && typeof r.address === 'object' ? r.address : {}) as Record<string, unknown>;
    const nummer = text(a.house_number);
    const gata = text(a.road) || text(a.pedestrian) || text(a.footway) || text(a.square);
    const postnr = r.type === 'postcode' ? text(a.postcode) : '';
    const forsta = text(r.display_name).split(',')[0]?.trim() ?? '';
    const namn = gata ? (nummer ? `${gata} ${nummer}` : gata) : postnr || text(r.name) || forsta;
    if (!namn) continue;
    const ort = text(a.village) || text(a.town) || text(a.city) || text(a.hamlet) || text(a.suburb);
    const kommun = text(a.municipality);
    const under = ort && kommun && !kommun.startsWith(ort) ? `${ort}, ${kommun}` : kommun || ort || text(a.county);
    const nyckel = `${normalisera(namn)}|${normalisera(under)}`;
    if (sett.has(nyckel)) continue;
    sett.add(nyckel);
    ut.push({ lat, lon, namn, under, hus: Boolean(nummer) });
  }
  return ut;
}

/** Söker adressen. Kastar aldrig: ett nätfel blir `ok: false`. */
export async function sokAdress(q: string, antal: number, hamta: typeof fetch = fetch): Promise<Adresssvar> {
  try {
    const svar = await hamta(adressUrl(q, antal), { headers: { Accept: 'application/json' } });
    if (!svar.ok) return { ok: false, traffar: [] };
    return { ok: true, traffar: tolkaTraffar(await svar.json().catch(() => null)) };
  } catch {
    return { ok: false, traffar: [] };
  }
}
