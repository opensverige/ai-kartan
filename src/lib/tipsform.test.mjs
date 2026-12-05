// Tester för formuläret "Lägg till en organisation" på sajten.
//   npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import YAML from 'yaml';
import {
  arendetext,
  arendetitel,
  enRad,
  faltfel,
  formateraOrgnr,
  FORMULARFRAS,
  githubLank,
  harPersonnummer,
  hittaKand,
  normaliseraLank,
  orgnrLage,
  rensa,
  RUBRIK,
  TOMT,
  valideraAlla,
} from './tipsform.ts';
import { bedomTips, hittaDubblett, FORMULARFRAS as BOTENS_FRAS } from '../../scripts/lib/tips.mjs';
import { personnummerI } from '../../scripts/lib/arende.mjs';
import { lasOrganisationer } from '../../scripts/lib/organisationer.mjs';

const ok = { ...TOMT, namn: 'Exempelbolaget', webbplats: 'exempelbolaget.se', belagg: 'https://exempelbolaget.se/produkt' };
const poster = lasOrganisationer().filter((p) => p.data).map((p) => p.data);

test('en länk utan https får https, och det som inte är en webbadress avvisas', () => {
  assert.equal(normaliseraLank('exempel.se'), 'https://exempel.se');
  assert.equal(normaliseraLank('  www.exempel.se/produkt/ '), 'https://www.exempel.se/produkt');
  assert.equal(normaliseraLank('http://exempel.se'), 'http://exempel.se');
  assert.equal(normaliseraLank('Exempel.SE'), 'https://exempel.se');
  for (const fel of ['', 'exempel', 'exempel bolaget.se', 'javascript:alert(1)', 'ftp://exempel.se', 'https://user:pw@exempel.se', 'https://localhost', 'https://1.2.3.4']) {
    assert.equal(normaliseraLank(fel), null, fel);
  }
});

test('ett giltigt organisationsnummer godkänns, och varje nummer på kartan är giltigt', () => {
  const nummer = poster.map((d) => d.org_number?.value).filter((v) => typeof v === 'string' && v);
  assert.ok(nummer.length > 50, 'kartan har nummer att pröva mot');
  for (const n of nummer) assert.equal(orgnrLage(n), 'ok', n);
  assert.equal(orgnrLage(nummer[0].replace('-', '')), 'ok');
  assert.equal(orgnrLage(`16${nummer[0].replace('-', '')}`), 'ok');
  assert.equal(formateraOrgnr(`16${nummer[0].replace('-', '')}`), nummer[0]);
});

test('ett personnummer känns igen före kontrollsiffran', () => {
  assert.equal(orgnrLage('850101-1234'), 'personnummer');
  assert.equal(orgnrLage('19850101-1234'), 'personnummer');
  assert.equal(orgnrLage('8501011234'), 'personnummer');
  // Samordningsnummer: dagen plus 60, månaden står kvar på tredje och fjärde plats.
  assert.equal(orgnrLage('850161-1234'), 'personnummer');
});

test('fel kontrollsiffra och fel längd ger var sitt besked', () => {
  const rätt = poster.map((d) => d.org_number?.value).find((v) => typeof v === 'string' && v);
  const sista = Number(rätt.at(-1));
  assert.equal(orgnrLage(`${rätt.slice(0, -1)}${(sista + 1) % 10}`), 'kontroll');
  assert.equal(orgnrLage('556000-000'), 'format');
  assert.equal(orgnrLage('abc'), 'format');
  assert.equal(orgnrLage(''), 'tomt');
});

test('formulärets personnummerkontroll är densamma som botens', () => {
  for (const text of ['850101-1234', 'Bolaget 19850101-1234', '556000-0000', 'SE556000000001', 'Box 1234, 111 22 Stockholm', '0701234567']) {
    assert.equal(harPersonnummer(text), personnummerI(text).length > 0, text);
  }
});

test('ett komplett tips har inga fel, och de tre första fälten krävs', () => {
  assert.deepEqual(valideraAlla(ok), {});
  const fel = valideraAlla(TOMT);
  assert.deepEqual(Object.keys(fel), ['namn', 'webbplats', 'belagg']);
});

test('adressen och numret är valfria, men prövas när de är ifyllda', () => {
  assert.equal(faltfel('adress', { ...ok, adress: 'Storgatan 1, Helsingborg' }), '');
  assert.match(faltfel('adress', { ...ok, adress: 'https://exempel.se/kontakt' }), /utan länk/);
  assert.match(faltfel('orgnr', { ...ok, orgnr: '850101-1234' }), /personnummer/);
  // En enskild firma skickar varken adress eller nummer, så de prövas inte heller.
  assert.equal(faltfel('orgnr', { ...ok, orgnr: '850101-1234', enskild: true }), '');
});

test('fritext kan inte nämna konton, länka bilder eller bryta raden', () => {
  assert.equal(enRad('Hej @octocat\n![x](https://a.se/b.png)'), 'Hej @\u200boctocat !x(https://a.se/b.png)');
  assert.equal(enRad('Bolaget  <b>AB</b>'), 'Bolaget bAB/b');
  assert.equal(enRad('info@exempel.se'), 'info@\u200bexempel.se');
});

test('en enskild firma skickar varken adress eller nummer', () => {
  const r = rensa({ ...ok, adress: 'Hemgatan 3, Ort', orgnr: '850101-1234', enskild: true });
  assert.equal(r.adress, '');
  assert.equal(r.orgnr, '');
});

test('ärendet från formuläret läses av tipsboten som ett från GitHub', () => {
  const nummer = poster.map((d) => d.org_number?.value).find((v) => typeof v === 'string' && v);
  const f = rensa({ ...ok, namn: 'Helt Nytt Bolag', webbplats: 'heltnytt-bolag.se', adress: 'Storgatan 1, Helsingborg', orgnr: nummer.replace('-', '') });
  const r = bedomTips(arendetext(f), []);
  assert.deepEqual(r.fel, []);
  assert.deepEqual(r.tips, { namn: 'Helt Nytt Bolag', webbplats: 'https://heltnytt-bolag.se', belagg: 'https://exempelbolaget.se/produkt', orgnr: nummer, enskild: false });
  assert.equal(r.rensadKropp, null);
  assert.equal(r.formular, true, 'boten ska känna igen ärendet som ett från sajten');
  assert.equal(arendetitel(f), 'Lägg till: Helt Nytt Bolag');

  const enskild = bedomTips(arendetext(rensa({ ...ok, enskild: true })), []);
  assert.equal(enskild.tips.enskild, true);
  assert.deepEqual(enskild.fel, []);
  assert.equal(enskild.rensadKropp, null, 'formuläret skickar varken adress eller nummer för en enskild firma');
});

test('boten och formuläret använder samma fras för ärenden från sajten', () => {
  assert.equal(FORMULARFRAS, BOTENS_FRAS);
});

test('formulärets rubriker är mallens etiketter', () => {
  const mall = YAML.parse(fs.readFileSync(new URL('../../.github/ISSUE_TEMPLATE/1-lagg-till.yml', import.meta.url), 'utf8'));
  const etiketter = mall.body.filter((b) => b.type !== 'markdown').map((b) => b.attributes.label);
  assert.deepEqual(etiketter, Object.values(RUBRIK));
  const ids = mall.body.filter((b) => b.type !== 'markdown').map((b) => b.id);
  const lank = new URL(githubLank('https://github.com/opensverige/ai-kartan', { ...ok, adress: 'Storgatan 1, Ort' }));
  for (const nyckel of [...lank.searchParams.keys()].filter((k) => k !== 'template' && k !== 'title')) assert.ok(ids.includes(nyckel), nyckel);
});

test('dubbletter hittas som boten hittar dem, för varje organisation på kartan', () => {
  const kanda = poster.map((d) => ({ id: d.id, n: d.name?.value ?? d.id, w: d.website ?? null }));
  const befintliga = kanda.map((k) => ({ id: k.id, namn: k.n, webbplats: k.w }));
  for (const k of kanda) {
    assert.equal(hittaKand(k.n, k.w ?? '', kanda)?.id ?? null, hittaDubblett(k.n, k.w, befintliga)?.id ?? null, k.id);
    if (k.w) assert.equal(hittaKand('Något annat', k.w, kanda)?.id ?? null, hittaDubblett('Något annat', k.w, befintliga)?.id ?? null, k.w);
  }
  assert.equal(hittaKand('Finns inte AB', 'finns-inte-alls.se', kanda), null);
});
