// Tester för om en adress ligger i organisationens egen kommun.
//   npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { iForm, annanKommun } from './kommunlage.ts';

/** En kvadrat från (x0, y0) till (x1, y1) som sluten ring [lng, lat]. */
const ruta = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const VAST = { kod: '0001', form: { type: 'Polygon', coordinates: [ruta(0, 0, 1, 1)] } };
const OST = { kod: '0002', form: { type: 'Polygon', coordinates: [ruta(1, 0, 2, 1)] } };
const FORMER = [VAST, OST];

test('en punkt i formen är inne, en utanför är ute', () => {
  assert.equal(iForm(0.5, 0.5, VAST.form), true);
  assert.equal(iForm(1.5, 0.5, VAST.form), false);
});

test('en punkt i ett hål ligger inte i formen', () => {
  const medHal = { type: 'Polygon', coordinates: [ruta(0, 0, 3, 3), ruta(1, 1, 2, 2)] };
  assert.equal(iForm(0.5, 0.5, medHal), true);
  assert.equal(iForm(1.5, 1.5, medHal), false);
});

test('en multipolygon räknar alla sina delar', () => {
  const oar = { type: 'MultiPolygon', coordinates: [[ruta(0, 0, 1, 1)], [ruta(5, 5, 6, 6)]] };
  assert.equal(iForm(5.5, 5.5, oar), true);
  assert.equal(iForm(3, 3, oar), false);
});

test('en adress i den egna kommunen ger ingen annan kommun', () => {
  assert.equal(annanKommun(0.5, 0.5, '0001', FORMER), null);
});

test('en adress i grannkommunen ger grannens kod', () => {
  assert.equal(annanKommun(1.5, 0.5, '0001', FORMER), '0002');
});

test('en adress utanför alla former hör till den egna kommunen', () => {
  // Formerna är förenklade: en adress vid kajen kan hamna i vattnet utanför dem.
  assert.equal(annanKommun(0.5, 3, '0001', FORMER), null);
});

test('med de riktiga gränserna: Squidlers kontor ligger i Malmö, Klangs i Helsingborg', () => {
  const geo = JSON.parse(fs.readFileSync(new URL('../../public/geo/kommuner.geojson', import.meta.url), 'utf8'));
  const former = geo.features.map((f) => ({ kod: f.properties.kod, form: f.geometry }));
  assert.equal(annanKommun(12.99422, 55.61123, '1283', former), '1280');
  // Klang ligger vid hamnen, utanför den förenklade formen men i Helsingborg.
  assert.equal(annanKommun(12.68947, 56.04844, '1283', former), null);
  assert.equal(annanKommun(12.69591, 56.04742, '1283', former), null);
});
