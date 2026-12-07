// Bedömer ett tips från det korta formuläret "Lägg till en organisation".
// Ren logik utan in- och utmatning, så att reglerna går att testa: scripts/tips.test.mjs.

import { parsa, ikryssade, normaliseraUrl, personnummerI, utanNummer, arNummer, BORTTAGET } from './arende.mjs';

/** Står sist i ärenden från formuläret på sajten. Samma text som FORMULARFRAS i src/lib/tipsform.ts. */
export const FORMULARFRAS = 'Skickat via formuläret';
const ADRESS = 'Besöksadress (valfritt)';

/** Ärendetexten med ett fälts värde utbytt. Bara det fältet, så att samma ord på andra ställen står kvar. */
function utanFalt(kropp, rubrik) {
  return kropp
    .split(/^(?=### )/m)
    .map((del) => (del.startsWith(`### ${rubrik}\n`) ? `### ${rubrik}\n\n${BORTTAGET}\n\n` : del))
    .join('');
}

/** Länken om den går att läsa som en webbadress med domän, annars null. */
function lank(varde) {
  const u = normaliseraUrl(varde);
  if (!u) return null;
  try {
    return new URL(u).hostname.includes('.') ? u : null;
  } catch {
    return null;
  }
}

function adress(u) {
  try {
    const { hostname, pathname } = new URL(u);
    // En sökväg som bara är språk eller land, som /se eller /sv, är hela webbplatsen.
    return { vard: hostname.toLowerCase().replace(/^www\./, ''), stig: pathname.replace(/\/+$/, '').toLowerCase().replace(/^\/(sv|se|en|sv-se|en-se)$/, '') };
  } catch {
    return null;
  }
}

const jamforNamn = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(ab|aktiebolag)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Organisationen på kartan som tipset verkar gälla, eller null. */
export function hittaDubblett(namn, webbplats, organisationer) {
  const tips = webbplats ? adress(webbplats) : null;
  const tipsNamn = jamforNamn(namn);
  const traff = organisationer.find((o) => {
    if (tipsNamn && jamforNamn(o.namn) === tipsNamn) return true;
    const finns = o.webbplats ? adress(o.webbplats) : null;
    // Samma värd räcker inte: flera organisationer kan dela till exempel github.com, och en
    // institution har en undersida på sitt lärosätes webbplats. Det är en dubblett när sökvägen
    // är densamma, eller när den befintliga organisationen har hela webbplatsen som sin.
    return Boolean(tips && finns && tips.vard === finns.vard && (tips.stig === finns.stig || !finns.stig));
  });
  return traff ? { id: traff.id, namn: traff.namn } : null;
}

/**
 * Läser ärendetexten och avgör vad som ska hända med tipset.
 * `organisationer` är de som redan finns på kartan: { id, namn, webbplats }.
 */
export function bedomTips(kropp, organisationer) {
  const f = parsa(kropp);
  const enskild = ikryssade(f['Enskild firma']).length > 0;
  const namn = (f['Namn'] || '').replace(/\s+/g, ' ').trim();
  const angivetOrgnr = (f['Organisationsnummer (valfritt)'] || '').trim();
  const besoksadress = (f[ADRESS] || '').trim();

  // En enskild firmas organisationsnummer är personens personnummer, hur det än ser ut.
  // Ett streck eller ett "nej" i fältet är däremot inget nummer och ska inte bytas ut i ärendet.
  const bort = [...personnummerI(namn), ...personnummerI(angivetOrgnr), ...personnummerI(besoksadress)];
  if (enskild && arNummer(angivetOrgnr)) bort.push(angivetOrgnr);
  // En enskild firmas adress är oftast personens hem, och ärendet är öppet för alla.
  const adressBort = enskild && Boolean(besoksadress);
  const utanAdress = adressBort ? utanFalt(kropp, ADRESS) : kropp;
  const rensadKropp = utanNummer(utanAdress, bort) ?? (adressBort ? utanAdress : null);

  const webbplats = lank(f['Webbplats']);
  const belagg = lank(f['Länk till något ni byggt med AI']);
  const fel = [];
  if (!namn) fel.push('Namnet saknas.');
  if (!webbplats) fel.push('Webbplatsen saknas eller går inte att läsa som en länk. Skriv den som https://exempel.se.');
  if (!belagg) fel.push('Länken till något ni byggt med AI saknas eller går inte att läsa. Det får vara samma sida som webbplatsen.');

  return {
    tips: {
      namn,
      webbplats: webbplats ?? '',
      belagg: belagg ?? '',
      orgnr: enskild || personnummerI(angivetOrgnr).length ? '' : angivetOrgnr,
      enskild,
    },
    fel,
    dubblett: hittaDubblett(namn, webbplats, organisationer),
    rensadKropp,
    nummerBort: bort.length > 0,
    adressBort,
    // Den som tipsade via sajten har kanske inget konto och kan inte redigera eller kommentera.
    formular: kropp.includes(FORMULARFRAS),
  };
}

/** Vad som togs bort ur ärendet och varför. Används av tips.yml och tips-bot. */
export function rensningstext(resultat) {
  const delar = [];
  if (resultat.nummerBort) {
    delar.push('Ett nummer som såg ut som ett personnummer har tagits bort ur ärendet. För en enskild firma är organisationsnumret ett personnummer och ska aldrig skrivas här.');
  }
  if (resultat.adressBort) {
    delar.push('Adressen har tagits bort ur ärendet. För en enskild firma är adressen oftast ett hem, och ärendet är öppet för alla.');
  }
  delar.push('Till den som granskar: radera även den tidigare versionen ur ärendets redigeringshistorik.');
  return delar.join(' ');
}

/**
 * Svaret som boten skriver i ärendet. Det upprepar aldrig det tipsaren skrev:
 * texten ligger i ett publikt ärende och ska inte kunna användas för att nämna folk eller sprida länkar.
 */
export function skrivSvar(resultat, { sajt, repo, andrad = false }) {
  const stycken = [];
  if (resultat.rensadKropp) stycken.push(rensningstext(resultat));
  if (resultat.fel.length) {
    stycken.push(
      `${andrad ? 'Tack, ärendet är uppdaterat.' : 'Tack!'} ${resultat.fel.length === 1 ? 'En sak behöver' : 'Några saker behöver'} rättas innan vi kan gå vidare:`,
      resultat.fel.map((f) => `- ${f}`).join('\n'),
      resultat.formular
        ? 'Tipset kom via formuläret på sajten, så du behöver inte göra något. En människa läser ärendet och hör av sig här inom 14 dagar.'
        : 'Redigera ärendet (knappen ••• och sedan Edit), så läser vi det igen.',
    );
  } else if (resultat.dubblett) {
    stycken.push(
      `Tack! ${resultat.dubblett.namn} verkar redan finnas på kartan: ${sajt}/organisation/${resultat.dubblett.id}`,
      resultat.formular
        ? 'Stämmer något inte där, eller gäller tipset en annan organisation? Du behöver inte göra något mer. En människa läser ärendet och hör av sig här inom 14 dagar.'
        : 'Stämmer något inte där? Använd knappen Rätta via GitHub längst ned på den sidan. Gäller tipset en annan organisation, skriv det i en kommentar så tittar vi.',
    );
  } else {
    stycken.push(andrad ? 'Tack, ärendet är uppdaterat och ser bra ut.' : 'Tack! Tipset är mottaget.');
    stycken.push(
      resultat.tips.enskild
        ? 'Enskilda firmor tar vi inte emot än. En enskild firma är en person, och först ska det gå att få sin post borttagen utan att behöva ett konto. Ärendet ligger kvar, och vi hör av oss här när det öppnar.'
        : `Vi läser webbplatsen, skriver posten och hör av oss här i ärendet inom 14 dagar. En människa granskar den mot [kriterierna](${repo}/blob/main/kriterier.md) innan den publiceras. Det som står på er egen webbplats märks som egen uppgift, och det som går att bekräfta mot register märks som bekräftat.`,
    );
  }
  return `${stycken.join('\n\n')}\n`;
}
