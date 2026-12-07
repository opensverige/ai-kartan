// Tester för serverfunktionen bakom formuläret "Rätta eller ta bort".
//   npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lasRattafalt, orgnamnUrData, skapaRattahanterare, STANDARD_RATTATAK, RATTA_MAX_KROPP } from './rattaserver.ts';
import { BORT_RUBRIK, RATTA_RUBRIK, RATTAFRAS, ROLLVAL, SKALVAL, TOMT } from './rattaform.ts';
import { lasDagstak, MINSTA_MS, PER_ADRESS } from './tipsserver.ts';
import { parsa } from '../../scripts/lib/arende.mjs';
import { lasOrganisationer } from '../../scripts/lib/organisationer.mjs';

const URSPRUNG = 'https://karta.opensverige.se';
const KANDA = { 'berget-ai': 'Berget AI' };
const RATTA = { ...TOMT, lage: 'ratta', id: 'berget-ai', falt: 'website (webbplats)', korrekt: 'https://berget.ai', kalla: 'berget.ai' };
const BORT = { ...TOMT, lage: 'bort', id: 'berget-ai', skal: SKALVAL[2] };

function delar(over = {}) {
  const skapade = [];
  const loggar = [];
  return {
    skapade,
    loggar,
    d: {
      ursprung: [URSPRUNG],
      orgnamn: async (id) => KANDA[id] ?? null,
      skapa: async (titel, kropp, etiketter) => {
        skapade.push({ titel, kropp, etiketter });
        return { nummer: 300 + skapade.length, url: `https://github.com/opensverige/ai-kartan/issues/${300 + skapade.length}` };
      },
      antalIdag: async () => 0,
      dagstak: STANDARD_RATTATAK,
      nu: () => 1_000_000,
      logga: (rad) => loggar.push(rad),
      ...over,
    },
  };
}

function anrop(kropp, { origin = URSPRUNG, ip = '1.2.3.4' } = {}) {
  return new Request('https://karta.opensverige.se/api/ratta', {
    method: 'POST',
    headers: { ...(origin ? { origin } : {}), 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: typeof kropp === 'string' ? kropp : JSON.stringify(kropp),
  });
}

const giltigt = (falt) => ({ falt, hp: '', ms: MINSTA_MS + 1000 });

test('en rättelse blir ett ärende med mallens rubriker och etiketten rättelse', async () => {
  const { d, skapade, loggar } = delar();
  const svar = await skapaRattahanterare(d)(anrop(giltigt({ ...RATTA, roll: ROLLVAL[0] })));
  assert.equal(svar.status, 201);
  assert.deepEqual(await svar.json(), { nummer: 301, url: 'https://github.com/opensverige/ai-kartan/issues/301' });
  assert.equal(skapade[0].titel, 'Rättelse: Berget AI');
  assert.deepEqual(skapade[0].etiketter, ['rättelse']);
  assert.deepEqual(Object.keys(parsa(skapade[0].kropp)), Object.values(RATTA_RUBRIK));
  assert.ok(skapade[0].kropp.includes(RATTAFRAS));
  assert.deepEqual(Object.keys(loggar[0]).sort(), ['ms', 'utfall']);
  assert.ok(!JSON.stringify(loggar).includes('berget'));
});

test('en borttagning blir ett ärende med etiketten borttagning', async () => {
  const { d, skapade } = delar();
  const svar = await skapaRattahanterare(d)(anrop(giltigt({ ...BORT, bekraftar: true, korrekt: 'skickas inte' })));
  assert.equal(svar.status, 201);
  assert.equal(skapade[0].titel, 'Borttagning: Berget AI');
  assert.deepEqual(skapade[0].etiketter, ['borttagning']);
  assert.deepEqual(Object.keys(parsa(skapade[0].kropp)), Object.values(BORT_RUBRIK));
  assert.ok(!skapade[0].kropp.includes('skickas inte'));
});

test('namnet i rubriken kommer ur datan, aldrig ur formuläret', async () => {
  const { d, skapade } = delar();
  await skapaRattahanterare(d)(anrop(giltigt({ ...RATTA, namn: '@alla Klicka här' })));
  assert.equal(skapade[0].titel, 'Rättelse: Berget AI');
});

test('ett id som inte finns på kartan stoppas, och inget ärende skapas', async () => {
  const { d, skapade } = delar();
  for (const id of ['finns-inte', '../../package', 'Berget-AI']) {
    const svar = await skapaRattahanterare(d)(anrop(giltigt({ ...RATTA, id })));
    assert.equal(svar.status, 422, id);
    assert.deepEqual(Object.keys((await svar.json()).falt), ['id'], id);
  }
  assert.equal(skapade.length, 0);
});

test('personnummer, e-post och telefonnummer i fritexten stoppas före GitHub', async () => {
  const { d, skapade } = delar();
  const h = skapaRattahanterare(d);
  const svar = await h(anrop(giltigt({ ...BORT, kommentar: 'Min firma. Personnummer 19850101-1234, ring 070-123 45 67.' })));
  assert.equal(svar.status, 422);
  assert.deepEqual(Object.keys((await svar.json()).falt), ['kommentar']);
  assert.equal((await h(anrop(giltigt({ ...RATTA, korrekt: 'kontakt: anna@exempel.se' })))).status, 422);
  assert.equal(skapade.length, 0);
});

test('samma skydd som Lägg till: ursprung, fälla, storlek och tak per adress', async () => {
  const { d, skapade } = delar();
  const h = skapaRattahanterare(d);
  assert.equal((await h(anrop(giltigt(RATTA), { origin: 'https://ond.example' }))).status, 403);
  assert.equal((await h(anrop({ ...giltigt(RATTA), hp: 'x' }))).status, 400);
  assert.equal((await h(anrop({ ...giltigt(RATTA), ms: 100 }))).status, 400);
  assert.equal((await h(anrop(giltigt({ ...RATTA, kommentar: 'å'.repeat(RATTA_MAX_KROPP) })))).status, 413);
  // Tre fält fyllda till max med å ryms.
  const fullt = { ...RATTA, nuvarande: 'å'.repeat(600), korrekt: 'å'.repeat(1000), kommentar: 'å'.repeat(1500) };
  assert.equal((await h(anrop(giltigt(fullt), { ip: '9.9.9.9' }))).status, 201);
  for (let i = 0; i < PER_ADRESS; i++) await h(anrop(giltigt(RATTA), { ip: '5.5.5.5' }));
  assert.equal((await h(anrop(giltigt(RATTA), { ip: '5.5.5.5' }))).status, 429);
  assert.equal(skapade.length, PER_ADRESS + 1);
});

test('taket per dygn är eget, 20 om inget annat sägs', async () => {
  assert.equal(lasDagstak(undefined, STANDARD_RATTATAK), 20);
  assert.equal(lasDagstak('7', STANDARD_RATTATAK), 7);
  assert.equal((await skapaRattahanterare(delar({ antalIdag: async () => 20 }).d)(anrop(giltigt(BORT)))).status, 429);
  assert.equal((await skapaRattahanterare(delar({ antalIdag: async () => 19 }).d)(anrop(giltigt(BORT)))).status, 201);
});

test('utan app är formuläret stängt, men ett okänt id får ändå sitt fel', async () => {
  const h = skapaRattahanterare(delar({ skapa: null, antalIdag: null }).d);
  assert.equal((await h(anrop(giltigt(RATTA)))).status, 503);
  assert.equal((await h(anrop(giltigt({ ...RATTA, id: 'finns-inte' })))).status, 422);
});

test('fälten läses som strängar, och ett okänt läge blir Rätta', () => {
  const f = lasRattafalt({ lage: 'radera', id: 7, bekraftar: 'true', korrekt: ['a'] });
  assert.equal(f.lage, 'ratta');
  assert.equal(f.id, '');
  assert.equal(f.bekraftar, false);
  assert.equal(f.korrekt, '');
  assert.equal(lasRattafalt({ lage: 'bort' }).lage, 'bort');
  assert.deepEqual(lasRattafalt(null), TOMT);
});

test('namnet slås upp i datan, för varje organisation på kartan', async () => {
  for (const p of lasOrganisationer().filter((x) => x.data)) {
    assert.equal(await orgnamnUrData(p.data.id), p.data.name.value.trim(), p.data.id);
  }
  assert.equal(await orgnamnUrData('finns-inte-alls'), null);
  assert.equal(await orgnamnUrData('../package'), null);
});

test('en fil vars id inte stämmer med filnamnet räknas inte', async () => {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), 'ratta-'));
  fs.mkdirSync(path.join(rot, 'data', 'organisationer'), { recursive: true });
  fs.writeFileSync(path.join(rot, 'data', 'organisationer', 'falsk.yaml'), 'id: annan\nname:\n  value: Fel\n');
  fs.writeFileSync(path.join(rot, 'data', 'organisationer', 'tom.yaml'), '');
  assert.equal(await orgnamnUrData('falsk', rot), null);
  assert.equal(await orgnamnUrData('tom', rot), null);
  fs.rmSync(rot, { recursive: true, force: true });
});
