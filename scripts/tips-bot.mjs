#!/usr/bin/env node
// Automatiserad bot för att bearbeta tips-ärenden. Undersöker organisationen,
// verifierar belägg och skapar antingen ett YAML-utkast eller begär komplettering.
//
// Körs av .github/workflows/tips-bot.yml, men går att köra lokalt:
//
//   ISSUE_NUMBER=123 OPENAI_API_KEY=... node scripts/tips-bot.mjs
//   node scripts/tips-bot.mjs --nummer 123 --api-nyckel sk-...

import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { KATALOG_ORG, idagISverige, lasGeo, lasOrganisationer } from './lib/organisationer.mjs';
import { arendetext, parsa, normaliseraUrl, personnummerI, utanNummer, arNummer } from './lib/arende.mjs';
import { hittaDubblett } from './lib/tips.mjs';

const argv = process.argv.slice(2);
const arg = (namn) => {
  const i = argv.indexOf(namn);
  return i >= 0 ? argv[i + 1] : null;
};

const ISSUE_NUMBER = process.env.ISSUE_NUMBER || arg('--nummer');
const API_KEY = process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY || arg('--api-nyckel');
const API_TYPE = process.env.ANTHROPIC_API_KEY || arg('--api-nyckel')?.startsWith('sk-ant-') ? 'anthropic' : 'openai';
const IDAG = idagISverige();
const SAJT = (process.env.SITE_URL || 'https://karta.opensverige.se').replace(/\/$/, '');
const REPO = process.env.GITHUB_REPOSITORY || 'opensverige/ai-kartan';

if (!ISSUE_NUMBER) {
  console.error('ISSUE_NUMBER saknas. Sätt env-variabel eller använd --nummer');
  process.exit(1);
}

if (!API_KEY) {
  console.error('API-nyckel saknas. Sätt OPENAI_API_KEY eller ANTHROPIC_API_KEY.');
  process.exit(1);
}

function slug(s) {
  return s
    .toLowerCase()
    .replace(/[åä]/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/[éè]/g, 'e')
    .replace(/ü/g, 'u')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Hämtar innehåll från en URL med timeout och error handling. */
async function hamtaUrl(url) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'OpenSverige-AI-Kartan-Bot/1.0 (+https://github.com/opensverige/ai-kartan)',
      },
    });
    clearTimeout(timeout);
    if (!response.ok) return { ok: false, status: response.status, error: `HTTP ${response.status}` };
    const text = await response.text();
    return { ok: true, text: text.slice(0, 100000) }; // Begränsa till 100KB
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

/** Anropar LLM för att analysera webbplatsinnehåll. */
async function analyseraMedLLM(prompt, systemPrompt) {
  if (API_TYPE === 'anthropic') {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-3-5-sonnet-20241022',
        max_tokens: 2000,
        system: systemPrompt,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!response.ok) {
      throw new Error(`Anthropic API fel: ${response.status} ${await response.text()}`);
    }
    const data = await response.json();
    return data.content[0].text;
  } else {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        temperature: 0.1,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (!response.ok) {
      throw new Error(`OpenAI API fel: ${response.status} ${await response.text()}`);
    }
    const data = await response.json();
    return data.choices[0].message.content;
  }
}

/** Undersöker en organisation genom att läsa webbplatsen och belägget. */
async function undersokOrganisation(namn, webbplats, belagg, orgnr) {
  const resultat = {
    godkand: false,
    skallValideras: null,
    fel: [],
    varningar: [],
    osäkerheter: [],
    data: {},
    kriterier: {
      kriterium1: { uppfyllt: null, kalla: null, status: null, kommentar: '' },
      kriterium2: { uppfyllt: null, kalla: null, status: null, kommentar: '' },
      kriterium3: { uppfyllt: null, kalla: null, status: null, kommentar: '' },
    },
  };

  // Hämta webbplatsinnehåll
  const webbplatsData = await hamtaUrl(webbplats);
  if (!webbplatsData.ok) {
    resultat.fel.push(`Webbplatsen ${webbplats} går inte att nå: ${webbplatsData.error}`);
    resultat.kriterier.kriterium3.uppfyllt = false;
    resultat.kriterier.kriterium3.kommentar = `Webbplatsen svarar inte (${webbplatsData.error})`;
    return resultat;
  }

  // Hämta belägg
  const belaggData = await hamtaUrl(belagg);
  if (!belaggData.ok) {
    resultat.fel.push(`Belägget ${belagg} går inte att nå: ${belaggData.error}`);
    resultat.kriterier.kriterium2.uppfyllt = false;
    resultat.kriterier.kriterium2.kommentar = `Belägglänken svarar inte (${belaggData.error})`;
    return resultat;
  }

  // Analysera med LLM
  const systemPrompt = `Du är en objektiv granskare för OpenSveriges AI-karta. Din uppgift är att bedöma om en organisation uppfyller kriterierna.

VIKTIGA REGLER:
1. Hitta ALDRIG på källor eller information
2. Egen webbplats ger ALLTID status "claimed", ALDRIG "confirmed"
3. Rapportera bara vad du faktiskt ser på sidorna
4. Inga personuppgifter får samlas in
5. Enskilda firmor får INTE läggas till av en bot

KRITERIER:
1. Svensk koppling: Registrerad i Sverige (aktiebolag, myndighet, etc.)
2. Byggt något med AI: Publik länk till produkt, repo, demo, publikation
3. Finns på riktigt: Länkar fungerar, organisationen är aktiv

Svara i JSON med denna exakta struktur:
{
  "kriterium1_uppfyllt": true/false,
  "kriterium1_bevis": "Exakt citat eller observation från sidan",
  "kriterium2_uppfyllt": true/false,
  "kriterium2_bevis": "Vad som syns som AI-bygge",
  "kriterium2_typ": "produkt/repo/demo/publikation/case/annat",
  "kriterium3_uppfyllt": true/false,
  "typ": "bolag/myndighet/larosate/community/annat",
  "beskrivning": "Neutral beskrivning av vad de bygger med AI (20-300 tecken)",
  "erbjuder": ["produkt"/"utveckling"/"forskning"/"oppen_kallkod"/etc],
  "omraden": ["sprakteknik"/"datorseende"/"generell"/etc],
  "enskild_firma": true/false,
  "osäkerheter": ["Lista över saker du är osäker på"]
}`;

  const prompt = `Analysera denna organisation:

NAMN: ${namn}
WEBBPLATS: ${webbplats}
BELÄGG: ${belagg}
${orgnr ? `ORGANISATIONSNUMMER: ${orgnr}` : ''}

=== WEBBPLATSINNEHÅLL (${webbplats}) ===
${webbplatsData.text.slice(0, 15000)}

=== BELÄGGINNEHÅLL (${belagg}) ===
${belaggData.text.slice(0, 15000)}

Bedöm om organisationen uppfyller kriterierna och extrahera information. Svara ENDAST med JSON.`;

  try {
    const svar = await analyseraMedLLM(prompt, systemPrompt);
    // Extrahera JSON även om LLM lägger till text runt det
    const jsonMatch = svar.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('LLM returnerade inget giltigt JSON');
    }
    const analys = JSON.parse(jsonMatch[0]);

    // Kriterium 1: Svensk koppling
    resultat.kriterier.kriterium1.uppfyllt = analys.kriterium1_uppfyllt;
    resultat.kriterier.kriterium1.kalla = webbplats;
    resultat.kriterier.kriterium1.status = 'claimed';
    resultat.kriterier.kriterium1.kommentar = analys.kriterium1_bevis || '';

    // Kriterium 2: Byggt något med AI
    resultat.kriterier.kriterium2.uppfyllt = analys.kriterium2_uppfyllt;
    resultat.kriterier.kriterium2.kalla = belagg;
    resultat.kriterier.kriterium2.status = 'claimed';
    resultat.kriterier.kriterium2.kommentar = analys.kriterium2_bevis || '';

    // Kriterium 3: Finns på riktigt (redan testat genom att hämta sidorna)
    resultat.kriterier.kriterium3.uppfyllt = true;
    resultat.kriterier.kriterium3.kalla = webbplats;
    resultat.kriterier.kriterium3.status = 'claimed';
    resultat.kriterier.kriterium3.kommentar = 'Webbplats och belägg svarar';

    // Om enskild firma: avbryt
    if (analys.enskild_firma) {
      resultat.fel.push('Enskilda firmor tas inte emot än.');
      resultat.godkand = false;
      return resultat;
    }

    // Samla osäkerheter
    if (analys.osäkerheter && Array.isArray(analys.osäkerheter)) {
      resultat.osäkerheter = analys.osäkerheter;
    }

    // Om alla kriterier uppfyllda: bygg data
    if (analys.kriterium1_uppfyllt && analys.kriterium2_uppfyllt) {
      resultat.godkand = true;
      resultat.data = {
        namn,
        typ: analys.typ || 'bolag',
        beskrivning: analys.beskrivning || '',
        erbjuder: Array.isArray(analys.erbjuder) && analys.erbjuder.length > 0 ? analys.erbjuder : ['produkt'],
        omraden: Array.isArray(analys.omraden) && analys.omraden.length > 0 ? analys.omraden : ['generell'],
        belagg_typ: analys.kriterium2_typ || 'produkt',
      };
    } else {
      if (!analys.kriterium1_uppfyllt) {
        resultat.fel.push('Kriterium 1 (svensk koppling) uppfylls inte tydligt.');
      }
      if (!analys.kriterium2_uppfyllt) {
        resultat.fel.push('Kriterium 2 (byggt något med AI) uppfylls inte tydligt.');
      }
    }
  } catch (error) {
    resultat.fel.push(`LLM-analys misslyckades: ${error.message}`);
    resultat.osäkerheter.push('Automatisk analys kunde inte slutföras');
  }

  return resultat;
}

/** Skapar YAML-fil för en godkänd organisation. */
function skapaYAML(id, resultat, webbplats, belagg, orgnr, kommun) {
  const egen = (value, extra = {}) => ({
    value,
    status: 'claimed',
    source_url: webbplats,
    source_type: 'own_site',
    verified_at: IDAG,
    verified_by: 'agent',
    ...extra,
  });

  const org = {
    id,
    name: egen(resultat.data.namn),
    type: egen(resultat.data.typ),
    website: webbplats,
    description: egen(resultat.data.beskrivning.slice(0, 300)),
    offers: egen(resultat.data.erbjuder),
    areas: egen(resultat.data.omraden),
    kommun: kommun || { value: null, status: 'unknown', verified_at: IDAG, verified_by: 'agent', note: 'Ingen kommun kunde härledas automatiskt.' },
    evidence: [
      {
        url: belagg,
        kind: resultat.data.belagg_typ,
        status: 'claimed',
        verified_at: IDAG,
        verified_by: 'agent',
      },
    ],
    record_created_at: IDAG,
    record_updated_at: IDAG,
  };

  if (orgnr && resultat.data.typ !== 'enskild_firma') {
    org.org_number = egen(orgnr);
  }

  const ordning = [
    'id',
    'name',
    'legal_name',
    'type',
    'org_number',
    'website',
    'description',
    'offers',
    'areas',
    'kommun',
    'coordinates',
    'founded',
    'active',
    'evidence',
    'links',
    'self_submitted',
    'record_created_at',
    'record_updated_at',
  ];

  const sorterad = Object.fromEntries(ordning.filter((k) => k in org).map((k) => [k, org[k]]));

  return `# Automatiskt utkast från tips-bot (ärende #${ISSUE_NUMBER}).
# VARNING: Boten har undersökt webbplatsen och belägget, men en människa måste granska.
# verified_by: agent betyder att länken kontrollerades av AI, inte att organisationen är godkänd.

${YAML.stringify(sorterad, { lineWidth: 0 })}`;
}

/** Skapar maskinläsbar checklista för Grok Bot. */
function skapaChecklista(resultat, webbplats, belagg) {
  const lines = [
    '## 🤖 Bot-granskningsdata',
    '',
    '```yaml',
    `issue: ${ISSUE_NUMBER}`,
    'kriterier:',
    `  kriterium_1_svensk_koppling:`,
    `    uppfyllt: ${resultat.kriterier.kriterium1.uppfyllt}`,
    `    källa: ${resultat.kriterier.kriterium1.kalla || webbplats}`,
    `    status: ${resultat.kriterier.kriterium1.status || 'claimed'}`,
    `    kommentar: ${JSON.stringify(resultat.kriterier.kriterium1.kommentar)}`,
    `  kriterium_2_byggt_ai:`,
    `    uppfyllt: ${resultat.kriterier.kriterium2.uppfyllt}`,
    `    källa: ${resultat.kriterier.kriterium2.kalla || belagg}`,
    `    status: ${resultat.kriterier.kriterium2.status || 'claimed'}`,
    `    kommentar: ${JSON.stringify(resultat.kriterier.kriterium2.kommentar)}`,
    `  kriterium_3_finns_på_riktigt:`,
    `    uppfyllt: ${resultat.kriterier.kriterium3.uppfyllt}`,
    `    källa: ${resultat.kriterier.kriterium3.kalla || webbplats}`,
    `    status: ${resultat.kriterier.kriterium3.status || 'claimed'}`,
    `    kommentar: ${JSON.stringify(resultat.kriterier.kriterium3.kommentar)}`,
  ];

  if (resultat.osäkerheter.length > 0) {
    lines.push('osäkerheter:');
    resultat.osäkerheter.forEach((o) => lines.push(`  - ${JSON.stringify(o)}`));
  }

  lines.push('```');
  return lines.join('\n');
}

/** Huvudfunktion. */
async function main() {
  const kropp = arendetext();
  if (!kropp.trim()) {
    console.error('Ingen ärendetext hittades.');
    process.exit(1);
  }

  // Kontrollera personnummer först
  const f = parsa(kropp);
  const namn = (f['Namn'] || '').replace(/\s+/g, ' ').trim();
  const angivetOrgnr = (f['Organisationsnummer (valfritt)'] || '').trim();
  const enskild = (f['Enskild firma'] || '').includes('[x]') || (f['Enskild firma'] || '').includes('[X]');

  const bort = [...personnummerI(namn), ...personnummerI(angivetOrgnr)];
  if (enskild && arNummer(angivetOrgnr)) bort.push(angivetOrgnr);
  const rensadKropp = utanNummer(kropp, bort);

  if (rensadKropp) {
    fs.writeFileSync('kropp.md', rensadKropp, 'utf8');
    fs.writeFileSync(
      'svar.md',
      'Ett nummer som såg ut som ett personnummer har tagits bort ur ärendet. För en enskild firma är organisationsnumret ett personnummer och ska aldrig skrivas här. Till den som granskar: radera även den tidigare versionen ur ärendets redigeringshistorik.\n',
      'utf8',
    );
    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, 'rensad=true\n');
      fs.appendFileSync(process.env.GITHUB_OUTPUT, 'beslut=rensad\n');
    }
    process.exit(0);
  }

  const webbplats = normaliseraUrl(f['Webbplats']);
  const belagg = normaliseraUrl(f['Länk till något ni byggt med AI']);
  const orgnr = angivetOrgnr.replace(/^(\d{6})(\d{4})$/, '$1-$2');

  if (!namn || !webbplats || !belagg) {
    fs.writeFileSync(
      'svar.md',
      'Tipset kunde inte läsas. Namn, webbplats eller belägg saknas. Redigera ärendet så körs kontrollen igen.\n',
      'utf8',
    );
    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, 'beslut=fel\n');
    }
    process.exit(0);
  }

  // Kontrollera dubbletter
  const befintliga = lasOrganisationer()
    .filter((p) => p.data)
    .map((p) => ({ id: p.data.id, namn: p.data.name?.value ?? p.data.id, webbplats: p.data.website }));

  const dubblett = hittaDubblett(namn, webbplats, befintliga);
  if (dubblett) {
    fs.writeFileSync(
      'svar.md',
      `Tack! ${dubblett.namn} verkar redan finnas på kartan: ${SAJT}/organisation/${dubblett.id}\n\nStämmer något inte där? Använd knappen Rätta via GitHub längst ned på den sidan. Gäller tipset en annan organisation, skriv det i en kommentar så tittar vi.\n`,
      'utf8',
    );
    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, 'beslut=dubblett\n');
    }
    process.exit(0);
  }

  // Undersök organisationen
  console.log(`Undersöker ${namn}...`);
  const resultat = await undersokOrganisation(namn, webbplats, belagg, orgnr);

  if (resultat.godkand) {
    // Skapa YAML
    const id = slug(namn);
    const fil = path.join(KATALOG_ORG, `${id}.yaml`);

    if (fs.existsSync(fil)) {
      fs.writeFileSync(
        'svar.md',
        `Det finns redan en post med id \`${id}\` på kartan: ${SAJT}/organisation/${id}\n`,
        'utf8',
      );
      if (process.env.GITHUB_OUTPUT) {
        fs.appendFileSync(process.env.GITHUB_OUTPUT, 'beslut=dubblett\n');
      }
      process.exit(0);
    }

    fs.mkdirSync(KATALOG_ORG, { recursive: true });
    fs.writeFileSync(fil, skapaYAML(id, resultat, webbplats, belagg, orgnr, null), 'utf8');

    // Skriv PR-beskrivning med checklista
    const prBeskrivning = `Automatiskt utkast från tips-bot för ärende #${ISSUE_NUMBER}.

${skapaChecklista(resultat, webbplats, belagg)}

${resultat.osäkerheter.length > 0 ? `\n**⚠️ Osäkerheter som kräver mänsklig granskning:**\n${resultat.osäkerheter.map((o) => `- ${o}`).join('\n')}\n` : ''}

**Viktigt:** Detta är ett automatiskt utkast. En människa måste granska mot [kriterierna](https://github.com/${REPO}/blob/main/kriterier.md) innan merge.

Closes #${ISSUE_NUMBER}`;

    fs.writeFileSync('pr-kropp.md', prBeskrivning, 'utf8');

    // Skriv svar till ärendet
    const svar = `Tack! 🤖 Jag har undersökt webbplatsen och belägget och skapat ett utkast.

En pull request har öppnats: den kommer att länkas här automatiskt. En människa granskar den mot kriterierna innan publicering.

${resultat.osäkerheter.length > 0 ? `\n**Saker jag var osäker på:**\n${resultat.osäkerheter.map((o) => `- ${o}`).join('\n')}\n` : ''}`;

    fs.writeFileSync('svar.md', svar, 'utf8');

    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, `fil=${fil}\n`);
      fs.appendFileSync(process.env.GITHUB_OUTPUT, `id=${id}\n`);
      fs.appendFileSync(process.env.GITHUB_OUTPUT, `namn=${namn.replace(/[\r\n\[\]]/g, ' ')}\n`);
      fs.appendFileSync(process.env.GITHUB_OUTPUT, 'beslut=godkand\n');
    }

    console.log(`✓ YAML skapad: ${fil}`);
  } else {
    // Avslag: be om komplettering
    const checklistaText = skapaChecklista(resultat, webbplats, belagg);

    const svar = `Tack för tipset! 🤖 Jag har undersökt webbplatsen och belägget, men behöver mer information för att kunna lägga till organisationen på kartan.

**Vad som behöver kompletteras:**
${resultat.fel.map((f) => `- ${f}`).join('\n')}

${checklistaText}

**Vad du kan göra:**
- Lägg till en tydligare länk som visar vad ni byggt med AI (produkt, repo, demo, publikation)
- Se till att det framgår på webbplatsen att organisationen är registrerad i Sverige
- Redigera ärendet (knappen ••• → Edit) så undersöker jag det igen

Läs mer om kriterierna i [kriterier.md](https://github.com/${REPO}/blob/main/kriterier.md).`;

    fs.writeFileSync('svar.md', svar, 'utf8');

    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, 'beslut=vantar-belagg\n');
    }

    console.log('✗ Kriterier inte uppfyllda');
  }
}

main().catch((error) => {
  console.error('Fel:', error);
  fs.writeFileSync(
    'svar.md',
    `Tack för tipset! 🤖 Något gick fel när jag försökte undersöka organisationen automatiskt. En människa tittar på ärendet.\n\nFelmeddelande: ${error.message}\n`,
    'utf8',
  );
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, 'beslut=fel\n');
  }
  process.exit(1);
});
