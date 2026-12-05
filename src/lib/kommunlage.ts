// Om en adress ligger i organisationens egen kommun. Kommunen i datan är registrets säte, och
// kontoret kan ligga någon annanstans: Squidler har sätet i Helsingborg och kontoret i Malmö.
// Kartan placerar kommunens bubbla och zoomar in på kommunen efter organisationernas adresser,
// och då får en adress i en annan kommun inte dra med sig platsen. Reglerna står här, utan
// filer, så att de går att pröva. Kommunernas former läses i data.ts.

import type { Geometri } from './lankarta.ts';

export interface Kommunform {
  kod: string;
  form: Geometri;
}

/** Om punkten ligger i ringen, räknat med jämn–udda-regeln. Ringen står som [lng, lat]. */
function iRing(lng: number, lat: number, ring: number[][]): boolean {
  let inne = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[j];
    if (y1 > lat !== y2 > lat && lng < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inne = !inne;
  }
  return inne;
}

/** Om punkten ligger i formen: i en polygons yttre ring och inte i något av dess hål. */
export function iForm(lng: number, lat: number, form: Geometri): boolean {
  const polygoner = (form.type === 'Polygon' ? [form.coordinates] : form.coordinates) as number[][][][];
  return polygoner.some(([yttre, ...hal]) => iRing(lng, lat, yttre) && !hal.some((h) => iRing(lng, lat, h)));
}

/**
 * Koden för den kommun adressen ligger i, när det är en annan än organisationens egen. Null när
 * adressen ligger i den egna kommunen, och när den inte ligger i någon: formerna är förenklade,
 * så en adress vid vattnet kan hamna utanför alla, och den hör ändå till sin egen kommun.
 */
export function annanKommun(lng: number, lat: number, egen: string, former: Kommunform[]): string | null {
  const egenForm = former.find((f) => f.kod === egen);
  if (egenForm && iForm(lng, lat, egenForm.form)) return null;
  return former.find((f) => f.kod !== egen && iForm(lng, lat, f.form))?.kod ?? null;
}
