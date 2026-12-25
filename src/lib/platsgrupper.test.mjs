// Tester för kartans tre nivåer: län, kommuner och organisationerna själva.
//   npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { nivaForZoom, hemmaPoster, nalar, platsmitt, grupperaPerPlats, zoomgranser, platsEfterUtzoomning, ZOOM_KOMMUN, ZOOM_POSTER } from './platsgrupper.ts';

const post = (id, k, kn, lat = 59.3, lng = 18.0) => ({ id, k, kn, l: k ? k.slice(0, 2) : null, ln: k ? `Län ${k.slice(0, 2)}` : null, lat, lng });
const STHLM = [post('a', '0180', 'Stockholm', 59.32, 18.06), post('b', '0180', 'Stockholm', 59.34, 18.08)];
const SOLNA = post('c', '0184', 'Solna', 59.36, 18.0);
const UMEA = post('d', '2480', 'Umeå', 63.83, 20.26);
const UTAN = { id: 'e', k: null, kn: null, l: null, ln: null, lat: null, lng: null };

test('nivån följer zoomen: län, sedan kommuner, sedan organisationerna', () => {
  assert.equal(nivaForZoom(4.5), 'lan');
  assert.equal(nivaForZoom(ZOOM_KOMMUN), 'kommun');
  assert.equal(nivaForZoom(ZOOM_POSTER - 0.01), 'kommun');
  assert.equal(nivaForZoom(ZOOM_POSTER), 'poster');
});

test('en plats med flera organisationer blir en grupp med namn och antal', () => {
  const alla = [...STHLM, SOLNA, UMEA];
  const { grupper } = grupperaPerPlats(alla, 'kommun', platsmitt(alla, 'kommun'));
  assert.deepEqual(grupper.map((g) => [g.kod, g.namn, g.antal]), [['0180', 'Stockholm', 2]]);
});

test('en organisation som är ensam på sin plats ritas som sig själv', () => {
  const alla = [...STHLM, SOLNA, UMEA];
  const { ensamma } = grupperaPerPlats(alla, 'kommun', platsmitt(alla, 'kommun'));
  assert.deepEqual([...ensamma].sort(), ['c', 'd']);
});

test('på länsnivå räknas kommunerna i samma län ihop', () => {
  const alla = [...STHLM, SOLNA, UMEA];
  const { grupper, ensamma } = grupperaPerPlats(alla, 'lan', platsmitt(alla, 'lan'));
  assert.deepEqual(grupper.map((g) => [g.kod, g.namn, g.antal]), [['01', 'Län 01', 3]]);
  assert.deepEqual([...ensamma], ['d']);
});

test('gruppen ligger still när urvalet krymper, eftersom mittpunkten räknas på alla', () => {
  const alla = [...STHLM, post('f', '0180', 'Stockholm', 59.3, 18.1)];
  const mitt = platsmitt(alla, 'kommun');
  const hela = grupperaPerPlats(alla, 'kommun', mitt).grupper[0];
  const urval = grupperaPerPlats(STHLM, 'kommun', mitt).grupper[0];
  assert.deepEqual([urval.lng, urval.lat], [hela.lng, hela.lat]);
  assert.equal(urval.antal, 2);
});

test('organisationer utan plats hamnar varken i en grupp eller bland de ensamma', () => {
  const { grupper, ensamma } = grupperaPerPlats([UTAN, UMEA], 'kommun', platsmitt([UTAN, UMEA], 'kommun'));
  assert.equal(grupper.length, 0);
  assert.deepEqual([...ensamma], ['d']);
});

test('största gruppen kommer först, så att den ritas underst och får namnet först', () => {
  const alla = [SOLNA, post('g', '0184', 'Solna'), ...STHLM, post('h', '0180', 'Stockholm')];
  const { grupper } = grupperaPerPlats(alla, 'kommun', platsmitt(alla, 'kommun'));
  assert.deepEqual(grupper.map((g) => g.kod), ['0180', '0184']);
});

test('ett urval i en enda kommun zoomas in tills organisationerna syns', () => {
  const [min, max] = zoomgranser(STHLM);
  assert.ok(min >= ZOOM_POSTER, 'lägsta zoom ska ligga på nivån där organisationerna ritas');
  assert.ok(max > min);
});

test('ett urval över flera kommuner stannar på kommunnivån', () => {
  const [min, max] = zoomgranser([...STHLM, SOLNA]);
  assert.ok(min >= ZOOM_KOMMUN && max < ZOOM_POSTER);
});

test('den som zoomar ut under kommunnivån lämnar kommunen men är kvar i länet', () => {
  assert.deepEqual(platsEfterUtzoomning(ZOOM_POSTER - 3, { lan: '01', kommun: '0180' }), { lan: '01', kommun: '' });
});

test('den som zoomar ut till hela landet lämnar länet', () => {
  assert.deepEqual(platsEfterUtzoomning(4.5, { lan: '01', kommun: '0180' }), { lan: '', kommun: '' });
  assert.deepEqual(platsEfterUtzoomning(4.5, { lan: '01', kommun: '' }), { lan: '', kommun: '' });
});

test('en liten utzoomning ändrar inte platsen', () => {
  const plats = { lan: '01', kommun: '0180' };
  assert.deepEqual(platsEfterUtzoomning(ZOOM_POSTER - 0.5, plats), plats);
  assert.deepEqual(platsEfterUtzoomning(ZOOM_KOMMUN + 1, { lan: '01', kommun: '' }), { lan: '01', kommun: '' });
});

test('den som zoomar in lämnar aldrig platsen, även när zoomen slutar under gränsen', () => {
  const lan = { lan: '12', kommun: '' };
  assert.deepEqual(platsEfterUtzoomning(4.7, lan, 4.3), lan);
  const kommun = { lan: '01', kommun: '0180' };
  assert.deepEqual(platsEfterUtzoomning(9.9, kommun, 8.3), kommun);
});

test('utzoomning från en högre zoom lämnar platsen som förut', () => {
  assert.deepEqual(platsEfterUtzoomning(4.7, { lan: '12', kommun: '' }, 6.5), { lan: '', kommun: '' });
});

test('en tät kommun får gå ner till strax över nivåbytet, så att den får plats i smal vy', () => {
  const [min] = zoomgranser(STHLM);
  assert.ok(min >= ZOOM_POSTER && min < ZOOM_POSTER + 0.1);
});

// Squidler har sätet i Helsingborg och kontoret i Malmö. Helsingborgs bubbla och inzoomning
// hamnade mitt emellan, i Landskrona.
const HBG = [post('h1', '1283', 'Helsingborg', 56.047, 12.696), post('h2', '1283', 'Helsingborg', 56.048, 12.689)];
const KONTOR_I_MALMO = { ...post('h3', '1283', 'Helsingborg', 55.611, 12.994), ak: '1280' };

test('ett kontor i en annan kommun flyttar inte kommunens bubbla', () => {
  const [lng, lat] = platsmitt([...HBG, KONTOR_I_MALMO], 'kommun').get('1283');
  assert.ok(Math.abs(lat - 56.0475) < 1e-9 && Math.abs(lng - 12.6925) < 1e-9, `${lat} ${lng}`);
});

test('ett kontor i en annan kommun i samma län räknas med på länsnivå', () => {
  const alla = [...HBG, KONTOR_I_MALMO];
  const [, lat] = platsmitt(alla, 'lan').get('12');
  assert.ok(Math.abs(lat - (56.047 + 56.048 + 55.611) / 3) < 1e-9);
});

test('ett kontor i ett annat län flyttar inte länets bubbla', () => {
  const uppsala = post('u1', '0380', 'Uppsala', 59.86, 17.64);
  const iStockholm = { ...post('u2', '0380', 'Uppsala', 59.33, 18.06), ak: '0180' };
  const [, lat] = platsmitt([uppsala, iStockholm], 'lan').get('03');
  assert.equal(lat, 59.86);
});

test('inzoomningen på en kommun räknar bara kontoren i kommunen, men alla om ingen finns där', () => {
  assert.deepEqual(hemmaPoster([...HBG, KONTOR_I_MALMO], 'kommun').map((o) => o.id), ['h1', 'h2']);
  assert.deepEqual(hemmaPoster([KONTOR_I_MALMO], 'kommun').map((o) => o.id), ['h3']);
  assert.equal(zoomgranser(hemmaPoster([...HBG, KONTOR_I_MALMO], 'kommun'))[0], ZOOM_POSTER + 0.02);
});

// Ett bolag med säte i Stockholm och kontor i Göteborg och Borås.
const KONTOR = { ...post('k', '0180', 'Stockholm', 59.33, 18.07), p: [
  { k: '1480', kn: 'Göteborg', l: '14', ln: 'Län 14', lat: 57.7, lng: 11.97 },
  { k: '1490', kn: 'Borås', l: '14', ln: 'Län 14', lat: 57.72, lng: 12.94 },
] };
const GBG = post('g1', '1480', 'Göteborg', 57.71, 11.96);

test('nålarna är sätet och en per plats, med egna nycklar', () => {
  assert.deepEqual(nalar(KONTOR).map((n) => [n.nyckel, n.k, n.plats]), [['k', '0180', false], ['k@1480', '1480', true], ['k@1490', '1490', true]]);
  assert.deepEqual(nalar(UMEA).map((n) => n.nyckel), ['d']);
});

test('en plats räknas i sin kommun, men gruppen räknar organisationer och inte nålar', () => {
  const alla = [...STHLM, KONTOR, GBG];
  const kommun = grupperaPerPlats(alla, 'kommun', platsmitt(alla, 'kommun'));
  assert.deepEqual(kommun.grupper.map((g) => [g.kod, g.antal]), [['0180', 3], ['1480', 2]]);
  // Ensam i Borås: den nålen ritas som sig själv, medan sätet ligger i Stockholms grupp.
  assert.deepEqual([...kommun.ensamma], ['k@1490']);
  const lan = grupperaPerPlats(alla, 'lan', platsmitt(alla, 'lan'));
  // Två kontor i län 14 räknas som en organisation.
  assert.deepEqual(lan.grupper.map((g) => [g.kod, g.antal]), [['01', 3], ['14', 2]]);
});

test('en organisation som är ensam i ett län med två platser ritas med båda nålarna', () => {
  const alla = [...STHLM, KONTOR];
  const { grupper, ensamma } = grupperaPerPlats(alla, 'lan', platsmitt(alla, 'lan'));
  assert.deepEqual(grupper.map((g) => g.kod), ['01']);
  assert.deepEqual([...ensamma].sort(), ['k@1480', 'k@1490']);
});

test('ett kontor i en annan kommun flyttar inte bubblan, men en plats där räknas som hemma', () => {
  const plats = { k: '1280', kn: 'Malmö', l: '12', ln: 'Län 12', lat: 55.6, lng: 13.0 };
  const alla = [...HBG, { ...KONTOR_I_MALMO, p: [plats] }];
  const mitt = platsmitt(alla, 'kommun');
  assert.ok(Math.abs(mitt.get('1283')[1] - 56.0475) < 1e-9);
  assert.deepEqual(mitt.get('1280'), [13.0, 55.6]);
  assert.deepEqual(hemmaPoster(alla.flatMap(nalar), 'kommun').map((n) => n.nyckel), ['h1', 'h2', 'h3@1280']);
});
