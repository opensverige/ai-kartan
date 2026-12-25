// Laddar all data en gång per bygge och härleder det sidorna behöver.
// Källan är alltid data/organisationer/*.yaml. Ingen databas.

import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { ROT, lasOrganisationer, lasTaxonomi, lasGeo, harled } from '../../scripts/lib/organisationer.mjs';
import { platserPaLand } from '../../scripts/lib/landplatser.mjs';
import { hittaTypikoner } from './typikoner';
import { amnesslug, platsamnen, raknade, type Fragedata, type Platsamne } from './platsamne';
import type { Etiketter } from './sokindex.ts';
import type { Kunskap } from './fraga/typer.ts';
import { typrad } from './text';
import { annanKommun, type Kommunform } from './kommunlage.ts';

export type Status = 'confirmed' | 'claimed' | 'planned' | 'unknown' | 'not_applicable';
export type Typ = 'bolag' | 'enskild_firma' | 'myndighet' | 'kommun_region' | 'larosate' | 'community' | 'finansiar' | 'infrastruktur';

export interface Fakta<T = unknown> {
  value: T;
  status: Status;
  source_url?: string;
  source_type?: string;
  verified_at: string;
  verified_by?: string;
  note?: string;
  corroborated_at?: string;
  corroborated_by?: string;
}

export interface Belagg {
  url: string;
  kind: string;
  title?: string;
  status?: 'confirmed' | 'claimed';
  verified_at: string;
  verified_by?: string;
  note?: string;
  /** Kommunkoder för platserna där belägget visar AI-arbete. */
  platser?: string[];
}

export interface OrgData {
  id: string;
  name: Fakta<string>;
  legal_name?: Fakta<string | null>;
  type: Fakta<Typ>;
  org_number?: Fakta<string | null>;
  website: string;
  description: Fakta<string>;
  offers: Fakta<string[]>;
  areas: Fakta<string[]>;
  kommun: Fakta<string | null>;
  coordinates?: Fakta<{ lat: number; lng: number }>;
  platser?: Fakta<{ kommun: string }>[];
  founded?: Fakta<number | null>;
  active?: Fakta<boolean | null>;
  evidence: Belagg[];
  links?: { github?: string; huggingface?: string; linkedin?: string; wikidata?: string; infra_id?: string };
  self_submitted?: boolean;
  record_created_at: string;
  record_updated_at: string;
}

/**
 * En plats utöver sätet, härledd ur `platser`. `belagd` säger om ett belägg visar AI-arbete på orten.
 * Bara en belagd plats har en position, en ruta i kommunens rutnät och aldrig en adress.
 */
export interface AnnanPlats {
  kommun_kod: string;
  kommun_namn: string;
  kommun_slug: string;
  lan_kod: string;
  lan_namn: string | null;
  lan_slug: string | null;
  belagd: boolean;
  position: { lat: number; lng: number } | null;
}

export interface Harlett {
  platser: AnnanPlats[];
  kommun_namn: string | null;
  kommun_slug: string | null;
  lan_kod: string | null;
  lan_namn: string | null;
  lan_slug: string | null;
  position: { lat: number; lng: number } | null;
  position_typ: 'exakt' | 'kommun' | null;
  senast_verifierad: string | null;
  dagar_sedan_kontroll: number | null;
  antal_bekraftade: number;
  antal_fakta: number;
}

export interface Org extends OrgData {
  h: Harlett;
}

export interface Etikett {
  id: string;
  label: string;
  plural?: string;
  short?: string;
  description?: string;
  color?: string;
  may_confirm?: boolean;
  /** Bara typer: sorters belägg som räknas för kriterium 2. */
  belagg?: string[];
}

export interface Taxonomi {
  typer: Etikett[];
  erbjuder: Etikett[];
  omraden: Etikett[];
  status: Etikett[];
  kalltyper: Etikett[];
  belaggstyper: Etikett[];
}

export interface Kommun {
  kod: string;
  namn: string;
  slug: string;
  lan_kod: string;
  lan_namn: string;
  lat: number;
  lng: number;
  /** Varifrån punkten kommer: wikidata (tätortens mittpunkt) eller centroid (polygonens). */
  punkt_kalla?: 'wikidata' | 'centroid';
}
export interface Lan {
  kod: string;
  namn: string;
  slug: string;
  lat: number;
  lng: number;
  punkt_kalla?: 'wikidata' | 'centroid';
}

export interface AndringsRad {
  datum: string;
  commit: string;
  id: string;
  namn: string;
  falt: string;
  andring: string;
  gammalt: unknown;
  nytt: unknown;
  status: string | null;
  gammal_status?: string | null;
  kalla: string | null;
}

export interface Plats {
  typ: 'kommun' | 'lan';
  kod: string;
  namn: string;
  slug: string;
  lat: number;
  lng: number;
  organisationer: Org[];
  /** Organisationer med kontor här utan belägg för AI-arbete på orten. Står som text, räknas inte. */
  kontor: Org[];
  lan_kod?: string;
  lan_namn?: string;
  lan_slug?: string;
}

export interface Dataset {
  organisationer: Org[];
  perId: Map<string, Org>;
  taxonomi: Taxonomi;
  etikett: Record<keyof Taxonomi, Map<string, Etikett>>;
  kommuner: Kommun[];
  lan: Lan[];
  platser: { kommuner: Plats[]; lan: Plats[] };
  andringar: { generated_at: string | null; senaste_andring: string | null; rader: AndringsRad[] };
  statistik: {
    antal: number;
    per_typ: Record<string, number>;
    per_erbjuder: Record<string, number>;
    per_omrade: Record<string, number>;
    per_lan: Record<string, number>;
    med_bekraftat: number;
    andel_med_bekraftat: number;
    fakta_per_status: Record<Status, number>;
    senast_verifierad: string | null;
    aldsta_kontroll_dagar: number | null;
    antal_over_180_dagar: number;
    utan_plats: number;
  };
  byggd: string;
}

let cache: Dataset | null = null;

export function hamtaData(): Dataset {
  if (cache) return cache;
  const taxonomi = lasTaxonomi() as Taxonomi;
  const geo = lasGeo();
  const poster = lasOrganisationer();
  const trasiga = poster.filter((p) => p.fel || !p.data);
  if (trasiga.length) {
    throw new Error(`Ogiltiga datafiler: ${trasiga.map((p) => p.fil).join(', ')}. Kör npm run validera.`);
  }
  const jamfor = new Intl.Collator('sv');
  // Platserna inom en kommun delas ut på en gång: varje organisation får en egen ruta på land.
  const paLand = platserPaLand(poster.map((p) => p.data), geo);
  const organisationer: Org[] = poster
    .map((p) => ({ ...(p.data as OrgData), h: harled(p.data, geo, paLand) as Harlett }))
    .sort((a, b) => jamfor.compare(a.name.value, b.name.value));

  const etikett = Object.fromEntries(
    (Object.keys(taxonomi) as (keyof Taxonomi)[]).map((k) => [k, new Map(taxonomi[k].map((e) => [e.id, e]))]),
  ) as Record<keyof Taxonomi, Map<string, Etikett>>;

  const kommuner: Kommun[] = geo?.kommuner ?? [];
  const lan: Lan[] = geo?.lan ?? [];

  const perKommun = new Map<string, Org[]>();
  const perLan = new Map<string, Org[]>();
  const kontorPerKommun = new Map<string, Org[]>();
  const kontorPerLan = new Map<string, Org[]>();
  const lagg = (m: Map<string, Org[]>, kod: string, o: Org) => m.set(kod, [...(m.get(kod) ?? []), o]);
  // En organisation är med i varje kommun och varje län där den har sätet eller en plats med belägg,
  // en gång per ställe. Ett kontor utan belägg står bara som text, där organisationen inte redan är med.
  for (const o of organisationer) {
    const kommunerna = kommunkoder(o);
    const lanen = lankoder(o);
    for (const k of kommunerna) lagg(perKommun, k, o);
    for (const l of lanen) lagg(perLan, l, o);
    const kontor = o.h.platser.filter((p) => !p.belagd);
    for (const k of new Set(kontor.map((p) => p.kommun_kod))) if (!kommunerna.includes(k)) lagg(kontorPerKommun, k, o);
    for (const l of new Set(kontor.map((p) => p.lan_kod))) if (!lanen.includes(l)) lagg(kontorPerLan, l, o);
  }
  const platser = {
    kommuner: kommuner
      .filter((k) => perKommun.has(k.kod))
      .map<Plats>((k) => ({
        typ: 'kommun',
        kod: k.kod,
        namn: k.namn,
        slug: k.slug,
        lat: k.lat,
        lng: k.lng,
        lan_kod: k.lan_kod,
        lan_namn: k.lan_namn,
        lan_slug: lan.find((l) => l.kod === k.lan_kod)?.slug,
        organisationer: perKommun.get(k.kod)!,
        kontor: kontorPerKommun.get(k.kod) ?? [],
      }))
      .sort((a, b) => b.organisationer.length - a.organisationer.length || jamfor.compare(a.namn, b.namn)),
    lan: lan
      .filter((l) => perLan.has(l.kod))
      .map<Plats>((l) => ({ typ: 'lan', kod: l.kod, namn: l.namn, slug: l.slug, lat: l.lat, lng: l.lng, organisationer: perLan.get(l.kod)!, kontor: kontorPerLan.get(l.kod) ?? [] }))
      .sort((a, b) => b.organisationer.length - a.organisationer.length || jamfor.compare(a.namn, b.namn)),
  };

  const loggFil = path.join(ROT, 'history', 'changelog.json');
  const andringar = fs.existsSync(loggFil)
    ? (JSON.parse(fs.readFileSync(loggFil, 'utf8')) as Dataset['andringar'])
    : { generated_at: null, senaste_andring: null, rader: [] };

  const rakna = (nycklar: (o: Org) => string[]) => {
    const ut: Record<string, number> = {};
    for (const o of organisationer) for (const n of nycklar(o)) ut[n] = (ut[n] ?? 0) + 1;
    return ut;
  };
  const faktaPerStatus: Record<Status, number> = { confirmed: 0, claimed: 0, planned: 0, unknown: 0, not_applicable: 0 };
  for (const o of organisationer) {
    for (const f of allaFakta(o)) faktaPerStatus[f.fakta.status]++;
  }
  const medBekraftat = organisationer.filter((o) => o.h.antal_bekraftade > 0).length;
  const dagar = organisationer.map((o) => o.h.dagar_sedan_kontroll).filter((d): d is number => d !== null);
  const senast = organisationer.map((o) => o.h.senast_verifierad).filter((d): d is string => !!d).sort().at(-1) ?? null;

  cache = {
    organisationer,
    perId: new Map(organisationer.map((o) => [o.id, o])),
    taxonomi,
    etikett,
    kommuner,
    lan,
    platser,
    andringar,
    statistik: {
      antal: organisationer.length,
      per_typ: rakna((o) => [o.type.value]),
      per_erbjuder: rakna((o) => o.offers.value),
      per_omrade: rakna((o) => o.areas.value),
      per_lan: rakna(lankoder),
      med_bekraftat: medBekraftat,
      andel_med_bekraftat: organisationer.length ? Math.round((medBekraftat / organisationer.length) * 1000) / 10 : 0,
      fakta_per_status: faktaPerStatus,
      senast_verifierad: senast,
      aldsta_kontroll_dagar: dagar.length ? Math.max(...dagar) : null,
      antal_over_180_dagar: dagar.filter((d) => d > 180).length,
      utan_plats: organisationer.filter((o) => !o.h.position).length,
    },
    byggd: new Date().toISOString().slice(0, 10),
  };
  return cache;
}

/** Kommunerna där organisationen räknas: sätet först, sedan platserna med belägg. Varje kod en gång. */
export function kommunkoder(o: Org): string[] {
  return [...new Set([o.kommun?.value, ...o.h.platser.filter((p) => p.belagd).map((p) => p.kommun_kod)].filter((k): k is string => !!k))];
}

/** Länen där organisationen finns, varje län en gång. */
export function lankoder(o: Org): string[] {
  return [...new Set(kommunkoder(o).map((k) => k.slice(0, 2)))];
}

/** Fälten i den ordning de visas på organisationssidan, med svenska etiketter. */
export const FALT: { nyckel: keyof OrgData; etikett: string }[] = [
  { nyckel: 'name', etikett: 'Namn' },
  { nyckel: 'legal_name', etikett: 'Registrerat namn' },
  { nyckel: 'type', etikett: 'Organisationstyp' },
  { nyckel: 'org_number', etikett: 'Organisationsnummer' },
  { nyckel: 'description', etikett: 'Vad de bygger' },
  { nyckel: 'offers', etikett: 'Erbjuder' },
  { nyckel: 'areas', etikett: 'Områden' },
  { nyckel: 'kommun', etikett: 'Säte (kommun)' },
  { nyckel: 'coordinates', etikett: 'Position' },
  { nyckel: 'platser', etikett: 'Plats (kommun)' },
  { nyckel: 'founded', etikett: 'Grundat' },
  { nyckel: 'active', etikett: 'Aktiv' },
];

/** Varje plats blir en egen rad, med kommunkoden i ankaret. */
export function allaFakta(o: OrgData): { nyckel: keyof OrgData; ankare: string; etikett: string; fakta: Fakta }[] {
  const ut: { nyckel: keyof OrgData; ankare: string; etikett: string; fakta: Fakta }[] = [];
  for (const f of FALT) {
    if (f.nyckel === 'platser') {
      for (const p of o.platser ?? []) ut.push({ nyckel: f.nyckel, ankare: `plats-${p.value.kommun}`, etikett: f.etikett, fakta: p });
      continue;
    }
    const v = o[f.nyckel] as Fakta | undefined;
    if (v && typeof v === 'object' && 'status' in v) ut.push({ nyckel: f.nyckel, ankare: f.nyckel, etikett: f.etikett, fakta: v });
  }
  return ut;
}

/** Visningsvärde för ett fält. */
export function visaVarde(d: Dataset, o: Org, nyckel: keyof OrgData, fakta: Fakta): string {
  const v = fakta.value;
  if (v === null || v === undefined) return '–';
  switch (nyckel) {
    case 'type':
      return d.etikett.typer.get(v as string)?.label ?? String(v);
    case 'offers':
      return (v as string[]).map((x) => d.etikett.erbjuder.get(x)?.label ?? x).join(', ');
    case 'areas':
      return (v as string[]).map((x) => d.etikett.omraden.get(x)?.label ?? x).join(', ');
    case 'kommun':
      return o.h.kommun_namn ? `${o.h.kommun_namn}, ${o.h.lan_namn}` : String(v);
    case 'platser': {
      const kod = (v as { kommun: string }).kommun;
      const k = d.kommuner.find((x) => x.kod === kod);
      return k ? `${k.namn}, ${k.lan_namn}` : kod;
    }
    case 'coordinates': {
      const c = v as { lat: number; lng: number };
      return `${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}`;
    }
    case 'active':
      return v ? 'Ja' : 'Nej, nedlagd eller avregistrerad';
    default:
      return String(v);
  }
}

export function statusEtikett(d: Dataset, status: string): string {
  return d.etikett.status.get(status)?.label ?? status;
}
export function kalltypEtikett(d: Dataset, typ?: string): string {
  return typ ? d.etikett.kalltyper.get(typ)?.label ?? typ : '';
}

export function formateraDatum(iso: string | null | undefined): string {
  if (!iso) return '–';
  const [y, m, dd] = iso.split('-').map(Number);
  const manader = ['jan', 'feb', 'mars', 'april', 'maj', 'juni', 'juli', 'aug', 'sep', 'okt', 'nov', 'dec'];
  return `${dd} ${manader[(m ?? 1) - 1]} ${y}`;
}

/** Organisationstyper som har en ikon i public/ikoner/typ/, med adress. */
export function typikoner(): Record<string, string> {
  const typIds = hamtaData().taxonomi.typer.map((t) => t.id);
  return hittaTypikoner(typIds, (fil) => fs.existsSync(path.join(ROT, 'public', fil)), url);
}

/** Bygger en absolut eller basrelativ URL inom sajten. */
export function url(stig: string): string {
  const bas = import.meta.env.BASE_URL.replace(/\/$/, '');
  if (stig === '/') return bas || '/';
  return `${bas}${stig.startsWith('/') ? '' : '/'}${stig}`;
}

export function absolutUrl(stig: string): string {
  const site = (import.meta.env.SITE || 'https://karta.opensverige.se').replace(/\/$/, '');
  return `${site}${url(stig)}`;
}

export type Amne = Platsamne<Plats, Org>;
let amnen: { kommuner: Amne[]; lan: Amne[] } | null = null;

/** Platser och områden som får en sida tillsammans. Reglerna står i src/lib/platsamne.ts. */
export function hamtaPlatsamnen(): { kommuner: Amne[]; lan: Amne[] } {
  if (amnen) return amnen;
  const d = hamtaData();
  amnen = { kommuner: platsamnen<Org, Plats>(d.platser.kommuner), lan: platsamnen<Org, Plats>(d.platser.lan) };
  return amnen;
}

/** Sökvägen till sidan för en plats och ett område. */
export function amnesstig(amne: Amne): string {
  return `/${amne.plats.typ === 'kommun' ? 'plats' : 'lan'}/${amne.plats.slug}/${amnesslug(amne.omrade)}`;
}

const OFFENTLIGA = ['larosate', 'myndighet', 'kommun_region'] as const;

/** Underlaget till frågorna på en plats sida, räknat ur platsens organisationer. */
export function platsfragedata(plats: Plats): Fragedata {
  const d = hamtaData();
  const org = plats.organisationer;
  const etikett = (karta: Map<string, Etikett>) => (id: string) => karta.get(id)?.label ?? id;
  const medEtikett = (rader: [string, number][], karta: Map<string, Etikett>) => rader.map(([id, n]) => [etikett(karta)(id), n] as [string, number]);
  const perTyp = raknade(org.map((o) => o.type.value), etikett(d.etikett.typer));
  const senast = org.map((o) => o.h.senast_verifierad).filter(Boolean).sort().at(-1);
  return {
    typ: plats.typ,
    namn: plats.namn,
    n: org.length,
    typrad: typrad(perTyp, (id) => d.etikett.typer.get(id)),
    omraden: medEtikett(raknade(org.flatMap((o) => o.areas.value), etikett(d.etikett.omraden)), d.etikett.omraden),
    erbjuder: medEtikett(raknade(org.flatMap((o) => o.offers.value), etikett(d.etikett.erbjuder)), d.etikett.erbjuder),
    offentliga: OFFENTLIGA.map((slag) => ({
      slag,
      plural: d.etikett.typer.get(slag)?.plural ?? slag,
      namn: org.filter((o) => o.type.value === slag).map((o) => o.name.value),
    })).filter((o) => o.namn.length),
    bekraftade: org.filter((o) => o.h.antal_bekraftade > 0).length,
    senast: senast ? formateraDatum(senast) : null,
  };
}

/** Så många rader visar sidan Ändringar. Äldre dagar finns bara i JSON, och dit ska flödet då länka. */
export const ANDRINGAR_PA_SIDAN = 600;

/** Taxonomins etiketter, samma som kartan skickar till webbläsaren. */
export function etiketter(d: Dataset): Etiketter {
  return {
    typer: Object.fromEntries(d.taxonomi.typer.map((t) => [t.id, t.label])),
    typerPlural: Object.fromEntries(d.taxonomi.typer.map((t) => [t.id, t.plural ?? t.label])),
    erbjuder: Object.fromEntries(d.taxonomi.erbjuder.map((t) => [t.id, t.label])),
    omraden: Object.fromEntries(d.taxonomi.omraden.map((t) => [t.id, t.label])),
    lan: Object.fromEntries(d.lan.map((l) => [l.kod, l.namn])),
  };
}

/** Svaren om föreningen. Tom lista om filen saknas. */
export function hamtaKunskap(): Kunskap[] {
  const fil = path.join(ROT, 'data', 'fragor', 'opensverige.yaml');
  if (!fs.existsSync(fil)) return [];
  const data: unknown = YAML.parse(fs.readFileSync(fil, 'utf8'));
  return Array.isArray(data) ? (data as Kunskap[]) : [];
}

let kommunformer: Kommunform[] | null = null;

/** Kommunernas former ur public/geo/kommuner.geojson, en gång per bygge. Tom lista om filen saknas. */
function lasKommunformer(): Kommunform[] {
  if (kommunformer) return kommunformer;
  const fil = path.join(ROT, 'public', 'geo', 'kommuner.geojson');
  const features: { properties: { kod: string }; geometry: Kommunform['form'] }[] = fs.existsSync(fil)
    ? (JSON.parse(fs.readFileSync(fil, 'utf8')) as { features: { properties: { kod: string }; geometry: Kommunform['form'] }[] }).features
    : [];
  kommunformer = features.map((f) => ({ kod: f.properties.kod, form: f.geometry }));
  return kommunformer;
}

/** Kommunen en exakt adress ligger i, när det är en annan än sätets. Se kommunlage.ts. */
function adressensKommun(o: Org): string | null {
  const p = o.h.position;
  if (o.h.position_typ !== 'exakt' || !p || !o.kommun.value) return null;
  return annanKommun(p.lng, p.lat, o.kommun.value, lasKommunformer());
}

/** Kompakt post för kartan och listan i webbläsaren. */
export function tillKartpost(o: Org) {
  return {
    id: o.id,
    n: o.name.value,
    t: o.type.value,
    o: o.offers.value,
    a: o.areas.value,
    k: o.kommun.value,
    kn: o.h.kommun_namn,
    l: o.h.lan_kod,
    ln: o.h.lan_namn,
    lat: o.h.position?.lat ?? null,
    lng: o.h.position?.lng ?? null,
    pt: o.h.position_typ,
    // Kommunen adressen ligger i, när den inte är sätets. Kartan låter den inte flytta sätets plats.
    ak: adressensKommun(o),
    // Platserna utöver sätet: kommun, län och en ruta i kommunens rutnät.
    p: o.h.platser.flatMap((p) => (p.belagd && p.position ? [{ k: p.kommun_kod, kn: p.kommun_namn, l: p.lan_kod, ln: p.lan_namn, lat: p.position.lat, lng: p.position.lng }] : [])),
    d: o.description.value,
    s: o.h.senast_verifierad,
    c: o.h.antal_bekraftade,
    f: o.h.antal_fakta,
    w: o.website,
    i: o.links?.infra_id ?? null,
    ds: o.description.status,
    dv: o.description.verified_at ?? null,
  };
}
export type Kartpost = ReturnType<typeof tillKartpost>;

export const SAJT = {
  namn: 'OpenSverige AI-kartan',
  kort: 'AI-kartan',
  titel: 'Tech Embassy – Sveriges öppna AI-karta',
  tagline: 'Alla som bygger AI i Sverige, inte bara de som en kommitté har godkänt.',
  repo: 'https://github.com/opensverige/ai-kartan',
  discord: 'https://discord.gg/ZbV4qB34um',
  /** Kanalen där tillägg och rättelser tas emot. Länken fungerar bara för den som redan är med på servern. */
  discordKanal: { namn: 'infra-intag', url: 'https://discord.com/channels/1466847548864987289/1552282091331526696' },
  infra: 'https://infra.opensverige.se',
  opensverige: 'https://opensverige.se',
};
