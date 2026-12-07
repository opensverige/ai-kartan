// Formuläret "Lägg till en organisation" på sajten, för den som inte har GitHub. Samma regler gäller
// i webbläsaren och i serverfunktionen (api/tips.ts), så att det som godkänns i formuläret också
// godkänns när det skickas. Ärendet som skapas ser ut som det från GitHub-mallen
// .github/ISSUE_TEMPLATE/1-lagg-till.yml, så att tips.yml och scripts/lib/tips.mjs läser det utan
// ändringar. Rubrikerna här ska därför vara desamma som mallens etiketter.
// Ren logik utan in- och utmatning: tipsform.test.mjs.

export const RUBRIK = {
  namn: 'Namn',
  webbplats: 'Webbplats',
  belagg: 'Länk till något ni byggt med AI',
  adress: 'Besöksadress (valfritt)',
  orgnr: 'Organisationsnummer (valfritt)',
  enskild: 'Enskild firma',
} as const;

export const ENSKILD_RUTA = 'Det gäller en enskild firma.';
export const TITELPREFIX = 'Lägg till: ';
/** Står sist i varje ärende från formuläret. Serverns tak per dygn söker på den. */
export const FORMULARFRAS = 'Skickat via formuläret';

export interface Tipsfalt {
  namn: string;
  webbplats: string;
  belagg: string;
  adress: string;
  orgnr: string;
  enskild: boolean;
}

export type Faltnamn = 'namn' | 'webbplats' | 'belagg' | 'adress' | 'orgnr';
export type Faltfel = Partial<Record<Faltnamn, string>>;

export const MAX = { namn: 120, lank: 300, adress: 160 } as const;

/** Ett fält i formuläret som tomt, för att börja om. */
export const TOMT: Tipsfalt = { namn: '', webbplats: '', belagg: '', adress: '', orgnr: '', enskild: false };

const LANKLIKT = /https?:\/\/|www\.|\b[a-z0-9-]+\.(se|com|nu|io|ai|org|net)\b/i;

/**
 * Text på en rad, utan det som skulle göra något i ett publikt ärende: radbrytningar, tecken för
 * länkar, bilder och kod, och @ före ett namn, som annars nämner ett konto på GitHub.
 */
export function enRad(text: string): string {
  return String(text ?? '')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200d\u2028\u2029\ufeff]/g, ' ')
    .replace(/[<>[\]`]/g, '')
    .replace(/@(?=[A-Za-z0-9_-])/g, '@\u200b')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Länken som en fullständig adress, https:// om inget annat står. Null om det inte är en webbadress. */
export function normaliseraLank(varde: string): string | null {
  let u = String(varde ?? '').trim();
  if (!u || /\s/.test(u) || u.length > MAX.lank) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = `https://${u.replace(/^\/+/, '')}`;
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  // En riktig domän: minst en punkt och en toppdomän av bokstäver, eller en punycode-domän.
  if (!/^[a-z0-9.-]+\.([a-z]{2,}|xn--[a-z0-9-]+)$/i.test(url.hostname)) return null;
  return url.href.replace(/\/+$/, '');
}

/** Domänen utan www, för att visa vad som läses. */
export function doman(lank: string): string {
  try {
    return new URL(lank).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// Samma mönster som scripts/lib/arende.mjs: tio eller tolv siffror, med eller utan tecken före de fyra sista.
const NUMMER = /(?<!\d)(?:(?:16|18|19|20)\d{6}|\d{6}) *[-+–—./]? *\d{4}(?!\d)|(?<=SE ?)\d{10}(?=01(?!\d))/gi;

/** Sant om texten innehåller något som ser ut som ett personnummer eller samordningsnummer. */
export function harPersonnummer(text: string): boolean {
  return (String(text ?? '').match(NUMMER) ?? []).some((n) => Number(n.replace(/\D/g, '').slice(-10).slice(2, 4)) < 20);
}

/** Kontrollsiffran enligt Luhn, som organisationsnummer och personnummer har sist. */
function luhn(tio: string): boolean {
  let summa = 0;
  for (let i = 0; i < 10; i++) {
    let s = Number(tio[i]) * (i % 2 === 0 ? 2 : 1);
    if (s > 9) s -= 9;
    summa += s;
  }
  return summa % 10 === 0;
}

export type Orgnrlage = 'tomt' | 'ok' | 'format' | 'personnummer' | 'kontroll';

/**
 * Vad organisationsnumret är. Ett personnummer känns igen före kontrollsiffran: en enskild firmas
 * nummer är personens personnummer, och det ska aldrig in i ett publikt ärende.
 */
export function orgnrLage(varde: string): Orgnrlage {
  const text = String(varde ?? '').trim();
  if (!text) return 'tomt';
  if (!/^[\d\s+–—./-]+$/.test(text)) return 'format';
  const siffror = text.replace(/\D/g, '');
  if (siffror.length === 12 && /^(18|19|20)/.test(siffror)) return 'personnummer';
  const tio = siffror.length === 12 && siffror.startsWith('16') ? siffror.slice(2) : siffror;
  if (tio.length !== 10) return 'format';
  if (Number(tio.slice(2, 4)) < 20) return 'personnummer';
  return luhn(tio) ? 'ok' : 'kontroll';
}

/** Numret som 556000-0000. Lämnar texten som den är om den inte är tio siffror. */
export function formateraOrgnr(varde: string): string {
  const siffror = String(varde ?? '').replace(/\D/g, '');
  const tio = siffror.length === 12 && siffror.startsWith('16') ? siffror.slice(2) : siffror;
  return tio.length === 10 ? `${tio.slice(0, 6)}-${tio.slice(6)}` : String(varde ?? '').trim();
}

export const ORGNR_FEL: Record<Exclude<Orgnrlage, 'tomt' | 'ok'>, string> = {
  format: 'Skriv tio siffror, som 556000-0000.',
  personnummer: 'Det ser ut som ett personnummer. Skriv det inte här. Gäller det en enskild firma? Kryssa i rutan längre ned.',
  kontroll: 'Numret stämmer inte. Kolla siffrorna, den sista är en kontrollsiffra.',
};

/** Felet för ett fält, eller en tom sträng. Samma regler i webbläsaren och på servern. */
export function faltfel(namn: Faltnamn, f: Tipsfalt): string {
  switch (namn) {
    case 'namn': {
      const v = enRad(f.namn);
      if (!v) return 'Skriv organisationens namn.';
      if (v.length < 2) return 'Namnet är för kort.';
      if (v.length > MAX.namn) return `Högst ${MAX.namn} tecken.`;
      if (/https?:\/\/|www\./i.test(v)) return 'Skriv namnet här och länken i fältet för webbplats.';
      if (harPersonnummer(v)) return 'Namnet innehåller något som ser ut som ett personnummer.';
      return '';
    }
    case 'webbplats':
      if (!f.webbplats.trim()) return 'Skriv webbplatsens adress.';
      return normaliseraLank(f.webbplats) ? '' : 'Det går inte att läsa som en webbadress. Skriv till exempel exempelbolaget.se.';
    case 'belagg':
      if (!f.belagg.trim()) return 'Lägg till en länk. Det får vara samma som webbplatsen.';
      return normaliseraLank(f.belagg) ? '' : 'Det går inte att läsa som en webbadress. Skriv hela länken.';
    case 'adress': {
      if (f.enskild) return '';
      const v = enRad(f.adress);
      if (!v) return '';
      if (v.length > MAX.adress) return `Högst ${MAX.adress} tecken.`;
      if (LANKLIKT.test(v)) return 'Skriv bara adressen, utan länk.';
      if (harPersonnummer(v)) return 'Adressen innehåller något som ser ut som ett personnummer.';
      if (v.length < 4) return 'Skriv gata och ort.';
      return '';
    }
    case 'orgnr': {
      if (f.enskild) return '';
      const lage = orgnrLage(f.orgnr);
      return lage === 'tomt' || lage === 'ok' ? '' : ORGNR_FEL[lage];
    }
  }
}

export const FALTORDNING: readonly Faltnamn[] = ['namn', 'webbplats', 'belagg', 'adress', 'orgnr'];

export function valideraAlla(f: Tipsfalt): Faltfel {
  const fel: Faltfel = {};
  for (const namn of FALTORDNING) {
    const text = faltfel(namn, f);
    if (text) fel[namn] = text;
  }
  return fel;
}

/**
 * Fälten som de skickas vidare: rensade, länkarna fullständiga och numret formaterat. En enskild
 * firma får varken adress eller nummer med, eftersom båda kan peka ut en person.
 */
export function rensa(f: Tipsfalt): Tipsfalt {
  const enskild = Boolean(f.enskild);
  return {
    namn: enRad(f.namn).slice(0, MAX.namn),
    webbplats: normaliseraLank(f.webbplats) ?? '',
    belagg: normaliseraLank(f.belagg) ?? '',
    adress: enskild ? '' : enRad(f.adress).slice(0, MAX.adress),
    orgnr: enskild || orgnrLage(f.orgnr) !== 'ok' ? '' : formateraOrgnr(f.orgnr),
    enskild,
  };
}

const svar = (v: string): string => v || '_No response_';

/** Ärendets rubrik, som mallens. */
export function arendetitel(f: Tipsfalt): string {
  return `${TITELPREFIX}${enRad(f.namn).slice(0, MAX.namn)}`;
}

/** Ärendets text i samma form som GitHub skriver ett ifyllt formulär. Fälten ska vara rensade. */
export function arendetext(f: Tipsfalt): string {
  return [
    `### ${RUBRIK.namn}`,
    svar(f.namn),
    `### ${RUBRIK.webbplats}`,
    svar(f.webbplats),
    `### ${RUBRIK.belagg}`,
    svar(f.belagg),
    `### ${RUBRIK.adress}`,
    svar(f.adress),
    `### ${RUBRIK.orgnr}`,
    svar(f.orgnr),
    `### ${RUBRIK.enskild}`,
    `- [${f.enskild ? 'X' : ' '}] ${ENSKILD_RUTA}`,
    '---',
    `_${FORMULARFRAS} på karta.opensverige.se/lagg-till. Den som tipsade följer ärendet via länken och har kanske inget GitHub-konto._`,
  ].join('\n\n');
}

/** GitHub-mallen med fälten ifyllda, för den som vill skicka via GitHub i stället. */
export function githubLank(repo: string, f: Tipsfalt): string {
  const p = new URLSearchParams({ template: '1-lagg-till.yml', title: arendetitel(f) });
  const r = rensa(f);
  if (r.namn) p.set('namn', r.namn);
  if (r.webbplats) p.set('webbplats', r.webbplats);
  if (r.belagg) p.set('belagg', r.belagg);
  if (r.adress) p.set('adress', r.adress);
  if (r.orgnr) p.set('organisationsnummer', r.orgnr);
  return `${repo}/issues/new?${p.toString()}`;
}

// Dubbletter: samma regler som hittaDubblett i scripts/lib/tips.mjs, som boten använder i ärendet.

const jamforNamn = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(ab|aktiebolag)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function delar(u: string): { vard: string; stig: string } | null {
  try {
    const { hostname, pathname } = new URL(u);
    return {
      vard: hostname.toLowerCase().replace(/^www\./, ''),
      stig: pathname.replace(/\/+$/, '').toLowerCase().replace(/^\/(sv|se|en|sv-se|en-se)$/, ''),
    };
  } catch {
    return null;
  }
}

export interface Kand {
  id: string;
  n: string;
  w: string | null;
}

/** Organisationen på kartan som tipset verkar gälla, eller null. */
export function hittaKand(namn: string, webbplats: string, kanda: readonly Kand[]): Kand | null {
  const lank = normaliseraLank(webbplats);
  const tips = lank ? delar(lank) : null;
  const tipsNamn = jamforNamn(enRad(namn));
  return (
    kanda.find((o) => {
      if (tipsNamn && jamforNamn(o.n) === tipsNamn) return true;
      const finns = o.w ? delar(o.w) : null;
      return Boolean(tips && finns && tips.vard === finns.vard && (tips.stig === finns.stig || !finns.stig));
    }) ?? null
  );
}
