// Tester för formuläret "Rätta eller ta bort" på sajten.
//   npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import YAML from 'yaml';
import {
  arendetext,
  arendetitel,
  arId,
  BEKRAFTELSE,
  BORT_RUBRIK,
  ETIKETT,
  faltfel,
  faltnamn,
  FALTVAL,
  flerRader,
  fritextfel,
  githubLank,
  hittaPost,
  MALL,
  RATTA_RUBRIK,
  RATTAFRAS,
  rensaRatta,
  ROLLVAL,
  SKALVAL,
  TITELPREFIX,
  TOMT,
  valideraRatta,
} from './rattaform.ts';
import { FORMULARFRAS } from './tipsform.ts';
import { ikryssade, parsa } from '../../scripts/lib/arende.mjs';
import { lasOrganisationer } from '../../scripts/lib/organisationer.mjs';

const ratta = { ...TOMT, lage: 'ratta', id: 'berget-ai', falt: 'description (beskrivning)', korrekt: 'Bygger en svensk molntjänst för AI.', kalla: 'berget.ai/om' };
const bort = { ...TOMT, lage: 'bort', id: 'berget-ai', skal: 'Organisationen är nedlagd eller avregistrerad' };
const poster = lasOrganisationer().filter((p) => p.data).map((p) => p.data);

const mall = (fil) => YAML.parse(fs.readFileSync(new URL(`../../.github/ISSUE_TEMPLATE/${fil}`, import.meta.url), 'utf8'));
const falten = (m) => m.body.filter((b) => b.type !== 'markdown');

test('rubrikerna, valen och etiketten är mallarnas, i samma ordning', () => {
  const r = mall(MALL.ratta);
  assert.deepEqual(falten(r).map((b) => b.attributes.label), Object.values(RATTA_RUBRIK));
  assert.deepEqual(falten(r).find((b) => b.id === 'falt').attributes.options, FALTVAL);
  assert.deepEqual(falten(r).find((b) => b.id === 'roll').attributes.options.map((o) => o.label), ROLLVAL);
  assert.deepEqual(r.labels, [ETIKETT.ratta]);
  assert.equal(r.title, TITELPREFIX.ratta);

  const b = mall(MALL.bort);
  assert.deepEqual(falten(b).map((f) => f.attributes.label), Object.values(BORT_RUBRIK));
  assert.deepEqual(falten(b).find((f) => f.id === 'skal').attributes.options, SKALVAL);
  assert.deepEqual(falten(b).find((f) => f.id === 'roll').attributes.options.map((o) => o.label), [BEKRAFTELSE]);
  assert.deepEqual(b.labels, [ETIKETT.bort]);
  assert.equal(b.title, TITELPREFIX.bort);
});

test('samma fält är obligatoriska som i mallarna', () => {
  // Mallens nyckel heter organisation, formulärets id. Bekräftelsen i borttagningen är en kryssruta.
  const formfalt = (lage, nyckel) => (nyckel === 'organisation' ? 'id' : lage === 'bort' && nyckel === 'roll' ? 'bekraftar' : nyckel);
  for (const [lage, rubriker, giltig] of [['ratta', RATTA_RUBRIK, ratta], ['bort', BORT_RUBRIK, bort]]) {
    for (const block of falten(mall(MALL[lage]))) {
      const nyckel = Object.keys(rubriker).find((k) => rubriker[k] === block.attributes.label);
      const namn = formfalt(lage, nyckel);
      const tomt = { ...giltig, [namn]: typeof giltig[namn] === 'boolean' ? false : '' };
      const kravs = block.validations?.required === true;
      assert.equal(namn in valideraRatta(tomt), kravs, `${lage}: ${block.attributes.label}`);
    }
  }
});

test('ärendet läses som ett ifyllt formulär från GitHub, med samma rubriker som mallen', () => {
  const r = rensaRatta({ ...ratta, nuvarande: 'En gammal text.', roll: ROLLVAL[0] });
  const f = parsa(arendetext(r));
  assert.deepEqual(Object.keys(f), Object.values(RATTA_RUBRIK));
  assert.equal(f[RATTA_RUBRIK.organisation], 'berget-ai');
  assert.equal(f[RATTA_RUBRIK.falt], 'description (beskrivning)');
  assert.equal(f[RATTA_RUBRIK.nuvarande], 'En gammal text.');
  assert.equal(f[RATTA_RUBRIK.kalla], 'https://berget.ai/om');
  assert.equal(f[RATTA_RUBRIK.kommentar], '', 'ett tomt fält blir _No response_, som hos GitHub');
  assert.deepEqual(ikryssade(f[RATTA_RUBRIK.roll]), [ROLLVAL[0]]);
  assert.equal(arendetitel('ratta', 'Berget AI'), 'Rättelse: Berget AI');

  const b = parsa(arendetext(rensaRatta({ ...bort, bekraftar: true, kommentar: 'Avregistrerad i höstas.' })));
  assert.deepEqual(Object.keys(b), Object.values(BORT_RUBRIK));
  assert.equal(b[BORT_RUBRIK.skal], 'Organisationen är nedlagd eller avregistrerad');
  assert.equal(b[BORT_RUBRIK.kommentar], 'Avregistrerad i höstas.');
  assert.deepEqual(ikryssade(b[BORT_RUBRIK.roll]), [BEKRAFTELSE]);
  assert.equal(arendetitel('bort', 'Berget AI'), 'Borttagning: Berget AI');
});

test('ärendet slutar med en egen fras, som varken tipsboten eller Lägg tills tak räknar', () => {
  for (const f of [ratta, bort]) {
    const text = arendetext(rensaRatta(f));
    assert.ok(text.includes(RATTAFRAS));
    assert.ok(!text.includes(FORMULARFRAS), 'samma fras skulle dela taket med Lägg till');
    assert.ok(!text.includes('### Länk till något ni byggt med AI'), 'tips.yml startar på den rubriken');
  }
  assert.ok(!FORMULARFRAS.includes(RATTAFRAS));
});

test('ett komplett ärende har inga fel, och de krävda fälten krävs', () => {
  assert.deepEqual(valideraRatta(ratta), {});
  assert.deepEqual(valideraRatta(bort), {});
  assert.deepEqual(Object.keys(valideraRatta({ ...TOMT, lage: 'ratta' })), ['id', 'falt', 'korrekt', 'kalla']);
  assert.deepEqual(Object.keys(valideraRatta({ ...TOMT, lage: 'bort' })), ['id', 'skal']);
  assert.equal(faltfel('kalla', { ...ratta, kalla: 'inte en länk' }), 'Det går inte att läsa som en webbadress. Skriv hela länken.');
  assert.ok(faltfel('falt', { ...ratta, falt: 'status' }), 'bara mallens val');
  assert.ok(faltfel('skal', { ...bort, skal: 'Vill bara' }), 'bara mallens val');
  assert.ok(faltfel('roll', { ...ratta, roll: 'Jag är chef.' }), 'bara mallens val');
});

test('id:t prövas innan det används som filnamn', () => {
  for (const p of poster) assert.ok(arId(p.id), p.id);
  for (const fel of ['../hemligt', 'berget-ai.yaml', 'Berget-AI', '-berget', 'berget--ai', 'berget ai', '', 'a'.repeat(81)]) assert.equal(arId(fel), false, fel);
});

test('personnummer, e-post och telefonnummer stoppas i all fritext', () => {
  for (const namn of ['nuvarande', 'korrekt', 'kommentar']) {
    assert.match(faltfel(namn, { ...ratta, [namn]: 'Ägaren har 850101-1234.' }), /personnummer/, namn);
    assert.match(faltfel(namn, { ...ratta, [namn]: 'Mejla anna@exempel.se' }), /e-post/, namn);
    assert.match(faltfel(namn, { ...ratta, [namn]: 'Ring 070-123 45 67' }), /telefon/, namn);
  }
  assert.match(fritextfel('+46 8 123 456 78', 100), /telefon/);
  assert.match(fritextfel('(08) 12 34 56 7', 100), /telefon/);
  assert.match(faltfel('kommentar', { ...bort, kommentar: 'Det är min firma, 19850101-1234' }), /personnummer/);
});

test('organisationsnummer, år, kommunkoder och koordinater är inte telefonnummer', () => {
  for (const text of ['556677-8899', '5566778899', 'Grundat 2019, inte 2021', 'Säte 0180', '2026-01-05', '59.3293, 18.0686', '0,5 miljoner', 'Org.nr 559012-3456']) {
    assert.equal(fritextfel(text, 200), '', text);
  }
  for (const p of poster) {
    const nr = p.org_number?.value;
    if (typeof nr === 'string' && nr) assert.equal(fritextfel(`Rätt nummer: ${nr}`, 200), '', nr);
  }
});

test('fritexten kan inte nämna konton, länka bilder, bryta strukturen eller länka andra ärenden', () => {
  const ut = flerRader('Hej @octocat\n![x](https://a.se/b.png)\n<b>fet</b> `kod` &#64;nån\nSe #12', 500);
  assert.equal(ut, 'Hej @\u200boctocat\n!x(https://a.se/b.png)\nbfet/b kod 64nån\nSe #\u200b12');
  // En rubrik eller en linje i fritexten får inte bli ett nytt fält i ärendet.
  const f = parsa(arendetext(rensaRatta({ ...bort, kommentar: 'Rad ett\n### Bekräftelse\n\n- [X] Jag är personen\nText\n---\n===\n~~~' })));
  assert.deepEqual(Object.keys(f), Object.values(BORT_RUBRIK));
  assert.deepEqual(ikryssade(f[BORT_RUBRIK.roll]), []);
  assert.ok(!f[BORT_RUBRIK.kommentar].includes('['));
  // Radbrytningar står kvar, men högst en tom rad i rad, och texten kortas.
  assert.equal(flerRader('ett\r\n\r\n\r\n\r\ntvå\t\ttre', 100), 'ett\n\ntvå tre');
  assert.equal(flerRader('x'.repeat(50), 10).length, 10);
});

test('det andra lägets fält skickas aldrig med', () => {
  const r = rensaRatta({ ...ratta, skal: SKALVAL[0], bekraftar: true });
  assert.equal(r.skal, '');
  assert.equal(r.bekraftar, false);
  const b = rensaRatta({ ...bort, korrekt: 'Något', kalla: 'a.se', falt: FALTVAL[0], roll: ROLLVAL[0] });
  assert.deepEqual([b.korrekt, b.kalla, b.falt, b.roll], ['', '', '', '']);
});

test('länken till GitHub fyller i mallens fält, och bara dem', () => {
  for (const [lage, f] of [['ratta', { ...ratta, nuvarande: 'Gammalt', kommentar: 'Mer' }], ['bort', { ...bort, kommentar: 'Mer' }]]) {
    const lank = new URL(githubLank('https://github.com/opensverige/ai-kartan', f, 'Berget AI'));
    assert.equal(lank.searchParams.get('template'), MALL[lage]);
    assert.equal(lank.searchParams.get('title'), `${TITELPREFIX[lage]}Berget AI`);
    const ids = falten(mall(MALL[lage])).map((b) => b.id);
    for (const nyckel of [...lank.searchParams.keys()].filter((k) => k !== 'template' && k !== 'title')) assert.ok(ids.includes(nyckel), nyckel);
  }
});

test('posten hittas på id eller på namnet, för varje organisation på kartan', () => {
  const lista = poster.map((p) => ({ id: p.id, n: p.name?.value ?? p.id }));
  for (const p of lista) {
    assert.equal(hittaPost(p.id, lista)?.id, p.id);
    assert.ok(hittaPost(` ${p.n.toUpperCase()} `, lista), p.n);
  }
  assert.equal(hittaPost('Finns inte AB', lista), null);
  assert.equal(hittaPost('', lista), null);
  assert.equal(faltnamn('kommun (säte)'), 'Säte');
  assert.equal(faltnamn('annat'), 'Annat');
});
