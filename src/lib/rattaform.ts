// Formuläret "Rätta eller ta bort" på sajten, för den som inte har GitHub eller Discord. Samma regler
// gäller i webbläsaren och i serverfunktionen (api/ratta.ts), så att det som godkänns i formuläret
// också godkänns när det skickas. Ärendet ser ut som ett från GitHub-mallarna
// .github/ISSUE_TEMPLATE/rattelse.yml och borttagning.yml: samma rubriker, samma val och samma
// etiketter. Inget flöde svarar i de ärendena, så servern är den enda spärren mot personuppgifter i
// fritexten. Ren logik utan in- och utmatning: rattaform.test.mjs.

import { enRad, harPersonnummer, normaliseraLank, MAX as TIPSMAX } from './tipsform.ts';

/** Rätta en uppgift, eller ta bort hela posten. */
export type Lage = 'ratta' | 'bort';

export const RATTA_RUBRIK = {
  organisation: 'Organisationens id',
  falt: 'Vilket fält gäller det?',
  nuvarande: 'Vad står det nu?',
  korrekt: 'Vad ska det stå?',
  kalla: 'Källa som styrker det nya värdet',
  kommentar: 'Övrigt',
  roll: 'Vem är du?',
} as const;

export const BORT_RUBRIK = {
  organisation: 'Organisationens id',
  skal: 'Skäl',
  kommentar: 'Kommentar och eventuell källa',
  roll: 'Bekräftelse',
} as const;

/** Valen i mallens lista, ordagrant. */
export const FALTVAL: readonly string[] = [
  'name (namn)',
  'legal_name (registrerat namn)',
  'type (organisationstyp)',
  'org_number (organisationsnummer)',
  'description (beskrivning)',
  'offers (erbjuder)',
  'areas (områden)',
  'kommun (säte)',
  'coordinates (adress på kartan)',
  'founded (grundat)',
  'active (aktiv)',
  'evidence (belägg)',
  'website (webbplats)',
  'links (länkar)',
  'annat',
];

export const ROLLVAL: readonly string[] = ['Jag företräder organisationen.', 'Jag är utomstående och har en primärkälla.'];

export const SKALVAL: readonly string[] = [
  'Organisationen är nedlagd eller avregistrerad',
  'Posten är en personuppgift (enskild firma) och jag är personen',
  'Organisationen vill inte vara med',
  'Dubblett av en annan post',
  'Uppfyller inte kriterierna',
  'Annat',
];

export const BEKRAFTELSE = 'Jag företräder organisationen eller är personen posten gäller.';

export const TITELPREFIX: Record<Lage, string> = { ratta: 'Rättelse: ', bort: 'Borttagning: ' };
export const ETIKETT: Record<Lage, string> = { ratta: 'rättelse', bort: 'borttagning' };
export const MALL: Record<Lage, string> = { ratta: 'rattelse.yml', bort: 'borttagning.yml' };

/**
 * Står sist i varje ärende från formuläret, och taket per dygn söker på den. Den innehåller inte
 * frasen från Lägg till, "Skickat via formuläret", så att de två formulären har var sitt tak.
 */
export const RATTAFRAS = 'Skickat utan konto';

export const MAX = { id: 80, nuvarande: 600, korrekt: 1000, kommentar: 1500, lank: TIPSMAX.lank, namn: TIPSMAX.namn } as const;

export interface Rattafalt {
  lage: Lage;
  id: string;
  falt: string;
  nuvarande: string;
  korrekt: string;
  kalla: string;
  /** Ett av ROLLVAL, eller tomt. */
  roll: string;
  skal: string;
  kommentar: string;
  /** Rutan i Bekräftelse, när posten ska bort. */
  bekraftar: boolean;
}

export type Rattafaltnamn = 'id' | 'falt' | 'nuvarande' | 'korrekt' | 'kalla' | 'kommentar' | 'roll' | 'skal';
export type Rattafel = Partial<Record<Rattafaltnamn, string>>;

export const TOMT: Rattafalt = {
  lage: 'ratta',
  id: '',
  falt: '',
  nuvarande: '',
  korrekt: '',
  kalla: '',
  roll: '',
  skal: '',
  kommentar: '',
  bekraftar: false,
};

/** Fälten i varje läge, i den ordning de står i formuläret. */
export const FALTORDNING: Record<Lage, readonly Rattafaltnamn[]> = {
  ratta: ['id', 'falt', 'nuvarande', 'korrekt', 'kalla', 'kommentar', 'roll'],
  bort: ['id', 'skal', 'kommentar'],
};

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Sant om texten kan vara ett id på kartan: små bokstäver, siffror och bindestreck. */
export function arId(v: string): boolean {
  const t = String(v ?? '');
  return t.length <= MAX.id && ID.test(t);
}

export const OKAND_ORG = 'Den organisationen finns inte på kartan. Välj den i listan.';

/** Vad fältet i mallen heter på svenska, för listan i formuläret: "kommun (säte)" blir "Säte". */
export function faltnamn(val: string): string {
  const svenska = /\(([^)]+)\)/.exec(val)?.[1] ?? val;
  return svenska.charAt(0).toUpperCase() + svenska.slice(1);
}

/**
 * Text på flera rader, utan det som skulle göra något i ett publikt ärende: tecken för länkar,
 * bilder, kod och HTML, rubriker och linjer som tar över ärendets struktur, @ före ett namn som
 * nämner ett konto, # före ett nummer som länkar till ett annat ärende, och teckenkoder som skulle
 * bli något av det. Radbrytningar står kvar, men aldrig fler än en tom rad i rad.
 */
export function flerRader(text: string, max: number): string {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200d\u2028\u2029\ufeff]/g, ' ')
    .replace(/&#?([a-z0-9]+);/gi, '$1')
    .replace(/[<>[\]`]/g, '')
    .replace(/@(?=[A-Za-z0-9_-])/g, '@\u200b')
    .replace(/#(?=\d)/g, '#\u200b')
    .split('\n')
    .map((rad) =>
      rad
        .replace(/[ \t]+/g, ' ')
        .trim()
        .replace(/^#+\s*/, '')
        .replace(/^(?:[-=]+|[-_*~\s]{3,})$/, ''),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max)
    .trim();
}

const EPOST = /[^\s@<>()[\]]+@[^\s@<>()[\]]+\.[a-z]{2,}/i;
// Ett svenskt telefonnummer: 0 eller +46 först, sedan minst sju siffror med mellanslag eller streck.
const TELEFON = /(?:\+46|0046|(?<![\w.,+-])0)(?:[\s()-]*\d){7,10}(?![\d])/;

/** Felet för en fritext, eller en tom sträng. Allt i ärendet blir publikt. */
export function fritextfel(text: string, max: number): string {
  const v = String(text ?? '').trim();
  if (v.length > max) return `Högst ${max} tecken.`;
  if (harPersonnummer(v)) return 'Det ser ut som ett personnummer. Ta bort det, allt här blir publikt.';
  if (EPOST.test(v)) return 'Ta bort e-postadressen. Allt här blir publikt, och vi svarar i ärendet.';
  if (TELEFON.test(v)) return 'Ta bort telefonnumret. Allt här blir publikt.';
  return '';
}

/** Felet för ett fält, eller en tom sträng. Om id:t finns på kartan avgör den som anropar. */
export function faltfel(namn: Rattafaltnamn, f: Rattafalt): string {
  switch (namn) {
    case 'id':
      if (!f.id.trim()) return 'Välj vilken organisation det gäller.';
      return arId(f.id.trim()) ? '' : OKAND_ORG;
    case 'falt':
      return FALTVAL.includes(f.falt) ? '' : 'Välj vilket fält det gäller.';
    case 'nuvarande':
      return fritextfel(f.nuvarande, MAX.nuvarande);
    case 'korrekt':
      if (!f.korrekt.trim()) return 'Skriv vad det ska stå.';
      return fritextfel(f.korrekt, MAX.korrekt);
    case 'kalla':
      if (!f.kalla.trim()) return 'Lägg till en länk som visar det nya värdet.';
      return normaliseraLank(f.kalla) ? '' : 'Det går inte att läsa som en webbadress. Skriv hela länken.';
    case 'kommentar':
      return fritextfel(f.kommentar, MAX.kommentar);
    case 'roll':
      return !f.roll || ROLLVAL.includes(f.roll) ? '' : 'Välj ett av alternativen.';
    case 'skal':
      return SKALVAL.includes(f.skal) ? '' : 'Välj ett skäl.';
  }
}

/** Felen i det valda läget. Fälten i det andra läget prövas inte och skickas inte. */
export function valideraRatta(f: Rattafalt): Rattafel {
  const fel: Rattafel = {};
  for (const namn of FALTORDNING[f.lage]) {
    const text = faltfel(namn, f);
    if (text) fel[namn] = text;
  }
  return fel;
}

/** Fälten som de skickas vidare: bara det valda läget, rensat, och länken fullständig. */
export function rensaRatta(f: Rattafalt): Rattafalt {
  const ratta = f.lage === 'ratta';
  return {
    lage: f.lage,
    id: f.id.trim(),
    falt: ratta && FALTVAL.includes(f.falt) ? f.falt : '',
    nuvarande: ratta ? flerRader(f.nuvarande, MAX.nuvarande) : '',
    korrekt: ratta ? flerRader(f.korrekt, MAX.korrekt) : '',
    kalla: ratta ? (normaliseraLank(f.kalla) ?? '') : '',
    roll: ratta && ROLLVAL.includes(f.roll) ? f.roll : '',
    skal: !ratta && SKALVAL.includes(f.skal) ? f.skal : '',
    kommentar: flerRader(f.kommentar, MAX.kommentar),
    bekraftar: !ratta && Boolean(f.bekraftar),
  };
}

const svar = (v: string): string => v || '_No response_';
const ruta = (kryss: boolean, text: string): string => `- [${kryss ? 'X' : ' '}] ${text}`;

/** Ärendets rubrik, som mallens. Namnet tas ur kartans data, aldrig ur formuläret. */
export function arendetitel(lage: Lage, namn: string): string {
  return `${TITELPREFIX[lage]}${enRad(namn).slice(0, MAX.namn)}`;
}

/** Ärendets text i samma form som GitHub skriver ett ifyllt formulär. Fälten ska vara rensade. */
export function arendetext(f: Rattafalt): string {
  const delar =
    f.lage === 'ratta'
      ? [
          `### ${RATTA_RUBRIK.organisation}`,
          f.id,
          `### ${RATTA_RUBRIK.falt}`,
          svar(f.falt),
          `### ${RATTA_RUBRIK.nuvarande}`,
          svar(f.nuvarande),
          `### ${RATTA_RUBRIK.korrekt}`,
          svar(f.korrekt),
          `### ${RATTA_RUBRIK.kalla}`,
          svar(f.kalla),
          `### ${RATTA_RUBRIK.kommentar}`,
          svar(f.kommentar),
          `### ${RATTA_RUBRIK.roll}`,
          ROLLVAL.map((r) => ruta(f.roll === r, r)).join('\n'),
        ]
      : [
          `### ${BORT_RUBRIK.organisation}`,
          f.id,
          `### ${BORT_RUBRIK.skal}`,
          svar(f.skal),
          `### ${BORT_RUBRIK.kommentar}`,
          svar(f.kommentar),
          `### ${BORT_RUBRIK.roll}`,
          ruta(f.bekraftar, BEKRAFTELSE),
        ];
  return [
    ...delar,
    '---',
    `_${RATTAFRAS} via formuläret på karta.opensverige.se/ratta. Den som skickade följer ärendet via länken och har kanske inget GitHub-konto. Svara här, så ser hen svaret._`,
  ].join('\n\n');
}

/** GitHub-mallen med fälten ifyllda, för den som vill skicka via GitHub i stället. */
export function githubLank(repo: string, f: Rattafalt, namn: string): string {
  const r = rensaRatta(f);
  const p = new URLSearchParams({ template: MALL[r.lage], title: `${TITELPREFIX[r.lage]}${enRad(namn)}`.trim() });
  if (arId(r.id)) p.set('organisation', r.id);
  if (r.lage === 'ratta') {
    if (r.nuvarande) p.set('nuvarande', r.nuvarande);
    if (r.korrekt) p.set('korrekt', r.korrekt);
    if (r.kalla) p.set('kalla', r.kalla);
  }
  if (r.kommentar) p.set('kommentar', r.kommentar);
  return `${repo}/issues/new?${p.toString()}`;
}

export interface Post {
  id: string;
  n: string;
}

const jamfor = (s: string): string =>
  enRad(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Posten som texten pekar ut: dess id, eller namnet som det står i listan. Annars null. */
export function hittaPost(text: string, poster: readonly Post[]): Post | null {
  const t = jamfor(text);
  if (!t) return null;
  return poster.find((p) => p.id === t) ?? poster.find((p) => jamfor(p.n) === t) ?? null;
}
