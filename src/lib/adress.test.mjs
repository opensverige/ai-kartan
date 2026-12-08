// Tester för adressökningen: vad som räknas som en adress, och hur Nominatims svar läses.
//   npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { adressUrl, arAdress, sokAdress, tolkaTraffar } from './adress.ts';

test('en gata med husnummer är en adress, med eller utan bokstav och ort', () => {
  for (const q of ['Österlenvägen 29', 'Drottninggatan 5B', 'Drottninggatan 5 b', 'Storgatan 3, Lund', 'Storgatan 3 Lund', 'S:t Eriksgatan 12', 'Gamla Kungsvägen 12 Stora Mellösa', 'Stureplan 4', 'Medborgarplatsen 3', 'Kungsholmstorg 6']) {
    assert.ok(arAdress(q), q);
  }
});

test('ett postnummer är en adress', () => {
  assert.ok(arAdress('272 31'));
  assert.ok(arAdress('27231'));
  assert.ok(arAdress('272 31 Simrishamn'));
});

test('ett tal i en fråga eller ett namn gör ingen adress', () => {
  for (const q of ['AI-bolag med 50 anställda i Göteborg', 'topp 10 AI-bolag', 'AI Act 2024', 'GPU 2026', 'Studio 5', 'Region Skåne 2030']) {
    assert.equal(arAdress(q), false, q);
  }
});

test('en fråga, ett ord eller ett namn utan nummer är ingen adress', () => {
  for (const q of ['', 'Stockholm', 'röst', 'Vad finns på Storgatan 5', 'Storgatan 5?', 'vilka bygger AI i Malmö', 'Neo4j', '2030', 'Storgatan']) {
    assert.equal(arAdress(q), false, q);
  }
});

test('adressen till Nominatim gäller bara Sverige och ber om adressdelarna', () => {
  const u = new URL(adressUrl(' Österlenvägen 29 ', 5));
  assert.equal(u.origin + u.pathname, 'https://nominatim.openstreetmap.org/search');
  assert.equal(u.searchParams.get('q'), 'Österlenvägen 29');
  assert.equal(u.searchParams.get('countrycodes'), 'se');
  assert.equal(u.searchParams.get('addressdetails'), '1');
  assert.equal(u.searchParams.get('limit'), '5');
});

// Förkortat ur ett riktigt svar på "Österlenvägen 29": gatan finns i två orter, numret i ingen.
const OSTERLEN = [
  { lat: '55.59', lon: '13.04', type: 'motorway', display_name: 'Österlenvägen, Riseberga, Malmö', address: { road: 'Österlenvägen', suburb: 'Riseberga', city: 'Malmö', municipality: 'Malmö kommun' } },
  { lat: '55.60', lon: '13.05', type: 'motorway', display_name: 'Österlenvägen, Valdemarsro, Malmö', address: { road: 'Österlenvägen', suburb: 'Valdemarsro', city: 'Malmö', municipality: 'Malmö kommun' } },
  { lat: '55.63', lon: '14.11', type: 'secondary', display_name: 'Österlenvägen, Nöteboda, Sankt Olof', address: { road: 'Österlenvägen', village: 'Sankt Olof', municipality: 'Simrishamns kommun' } },
];

test('samma gata i samma ort visas en gång, och orten står under', () => {
  const t = tolkaTraffar(OSTERLEN);
  assert.deepEqual(
    t.map((x) => [x.namn, x.under, x.hus]),
    [
      ['Österlenvägen', 'Malmö kommun', false],
      ['Österlenvägen', 'Sankt Olof, Simrishamns kommun', false],
    ],
  );
  assert.equal(t[0].lat, 55.59);
  assert.equal(t[1].lon, 14.11);
});

test('ett hus får sitt nummer, ett postnummer sitt nummer', () => {
  const [hus] = tolkaTraffar([
    { lat: '59.33', lon: '18.06', type: 'house', address: { house_number: '53', road: 'Drottninggatan', suburb: 'Klara', city: 'Stockholm', municipality: 'Stockholms kommun' } },
  ]);
  assert.deepEqual([hus.namn, hus.under, hus.hus], ['Drottninggatan 53', 'Stockholms kommun', true]);
  const [post] = tolkaTraffar([{ lat: '55.55', lon: '14.35', type: 'postcode', display_name: '272 31, Simrishamns kommun', address: { postcode: '272 31', municipality: 'Simrishamns kommun' } }]);
  assert.deepEqual([post.namn, post.under, post.hus], ['272 31', 'Simrishamns kommun', false]);
});

test('det som inte går att läsa hoppas över', () => {
  assert.deepEqual(tolkaTraffar(null), []);
  assert.deepEqual(tolkaTraffar({ error: 'x' }), []);
  assert.deepEqual(tolkaTraffar([null, 3, { lat: 1, lon: 2 }, { lat: 'x', lon: '2', address: { road: 'Gatan' } }]), []);
});

test('sökningen kastar aldrig: nätfel och felsvar blir ok falskt', async () => {
  assert.deepEqual(await sokAdress('Storgatan 3', 5, async () => { throw new Error('nät'); }), { ok: false, traffar: [] });
  assert.deepEqual(await sokAdress('Storgatan 3', 5, async () => new Response('', { status: 429 })), { ok: false, traffar: [] });
  const r = await sokAdress('Österlenvägen 29', 5, async () => new Response(JSON.stringify(OSTERLEN), { status: 200 }));
  assert.equal(r.ok, true);
  assert.equal(r.traffar.length, 2);
});
