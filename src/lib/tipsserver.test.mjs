// Tester för serverfunktionen bakom formuläret "Lägg till en organisation", och för GitHub-appen.
//   npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { skapaTipshanterare, MINSTA_MS, PER_ADRESS, lasDagstak, STANDARD_DAGSTAK } from './tipsserver.ts';
import { appJwt, lasNyckel, skapaGithub } from './githubapp.ts';
import { bedomTips } from '../../scripts/lib/tips.mjs';

const URSPRUNG = 'https://karta.opensverige.se';
const FALT = { namn: 'Exempelbolaget', webbplats: 'exempelbolaget.se', belagg: 'exempelbolaget.se/produkt', adress: '', orgnr: '', enskild: false };

function delar(over = {}) {
  const skapade = [];
  const loggar = [];
  return {
    skapade,
    loggar,
    d: {
      ursprung: [URSPRUNG],
      skapa: async (titel, kropp) => {
        skapade.push({ titel, kropp });
        return { nummer: 200 + skapade.length, url: `https://github.com/opensverige/ai-kartan/issues/${200 + skapade.length}` };
      },
      antalIdag: async () => 0,
      dagstak: 40,
      nu: () => 1_000_000,
      logga: (rad) => loggar.push(rad),
      ...over,
    },
  };
}

function anrop(kropp, { origin = URSPRUNG, ip = '1.2.3.4', typ = 'application/json', metod = 'POST' } = {}) {
  return new Request('https://karta.opensverige.se/api/tips', {
    method: metod,
    headers: { ...(origin ? { origin } : {}), 'content-type': typ, 'x-forwarded-for': `${ip}, 10.0.0.1` },
    body: metod === 'POST' ? (typeof kropp === 'string' ? kropp : JSON.stringify(kropp)) : undefined,
  });
}

const giltigt = (over = {}) => ({ falt: { ...FALT, ...over }, hp: '', ms: MINSTA_MS + 1000 });

test('ett giltigt tips blir ett ärende som tipsboten läser utan anmärkning', async () => {
  const { d, skapade, loggar } = delar();
  const svar = await skapaTipshanterare(d)(anrop(giltigt()));
  assert.equal(svar.status, 201);
  assert.equal(svar.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await svar.json(), { nummer: 201, url: 'https://github.com/opensverige/ai-kartan/issues/201' });
  assert.equal(skapade[0].titel, 'Lägg till: Exempelbolaget');
  const r = bedomTips(skapade[0].kropp, []);
  assert.deepEqual(r.fel, []);
  assert.equal(r.tips.webbplats, 'https://exempelbolaget.se');
  // Loggen har utfallet och tiden, aldrig fälten.
  assert.deepEqual(Object.keys(loggar[0]).sort(), ['ms', 'utfall']);
  assert.ok(!JSON.stringify(loggar).includes('Exempelbolaget'));
});

test('anrop från andra adresser, i fel format eller för stora stoppas', async () => {
  const h = skapaTipshanterare(delar().d);
  assert.equal((await h(anrop(giltigt(), { origin: 'https://ond.example' }))).status, 403);
  assert.equal((await h(anrop(giltigt(), { origin: null }))).status, 403);
  assert.equal((await h(anrop(giltigt(), { typ: 'text/plain' }))).status, 415);
  assert.equal((await h(anrop('{inte json'))).status, 400);
  assert.equal((await h(anrop(giltigt({ namn: 'x'.repeat(5000) })))).status, 413);
  assert.equal((await h(anrop(null, { metod: 'GET' }))).status, 405);
});

test('fällan stoppar robotar: det dolda fältet, och för snabbt ifyllt', async () => {
  const { d, skapade } = delar();
  const h = skapaTipshanterare(d);
  assert.equal((await h(anrop({ ...giltigt(), hp: 'https://spam.example' }))).status, 400);
  assert.equal((await h(anrop({ ...giltigt(), ms: 400 }))).status, 400);
  assert.equal((await h(anrop({ falt: FALT, hp: '' }))).status, 400);
  assert.equal(skapade.length, 0);
});

test('fel i fälten kommer tillbaka per fält, och inget ärende skapas', async () => {
  const { d, skapade } = delar();
  const svar = await skapaTipshanterare(d)(anrop(giltigt({ webbplats: 'inte en länk', orgnr: '850101-1234' })));
  assert.equal(svar.status, 422);
  const kropp = await svar.json();
  assert.equal(kropp.fel, 'ogiltigt');
  assert.deepEqual(Object.keys(kropp.falt), ['webbplats', 'orgnr']);
  assert.equal(skapade.length, 0);
});

test('en enskild firma skickar varken adress eller nummer till ärendet', async () => {
  const { d, skapade } = delar();
  const svar = await skapaTipshanterare(d)(anrop(giltigt({ enskild: true, adress: 'Hemgatan 3, Ort', orgnr: '850101-1234' })));
  assert.equal(svar.status, 201);
  assert.ok(!skapade[0].kropp.includes('Hemgatan'));
  assert.ok(!skapade[0].kropp.includes('850101'));
});

test('en adress får högst några ärenden i timmen, sedan nästa timme igen', async () => {
  let nu = 1_000_000;
  const { d, skapade } = delar({ nu: () => nu });
  const h = skapaTipshanterare(d);
  for (let i = 0; i < PER_ADRESS; i++) assert.equal((await h(anrop(giltigt()))).status, 201);
  assert.equal((await h(anrop(giltigt()))).status, 429);
  // En annan adress påverkas inte.
  assert.equal((await h(anrop(giltigt(), { ip: '5.6.7.8' }))).status, 201);
  nu += 61 * 60 * 1000;
  assert.equal((await h(anrop(giltigt()))).status, 201);
  assert.equal(skapade.length, PER_ADRESS + 2);
});

test('ett fel i fälten räknas inte mot taket', async () => {
  const h = skapaTipshanterare(delar().d);
  for (let i = 0; i < PER_ADRESS + 2; i++) await h(anrop(giltigt({ webbplats: '' })));
  assert.equal((await h(anrop(giltigt()))).status, 201);
});

test('taket per dygn gäller alla, och ett fel i räkningen stoppar inte', async () => {
  assert.equal((await skapaTipshanterare(delar({ antalIdag: async () => 40 }).d)(anrop(giltigt()))).status, 429);
  const svar = await skapaTipshanterare(delar({ antalIdag: async () => { throw new Error('nere'); } }).d)(anrop(giltigt()));
  assert.equal(svar.status, 201);
  assert.equal(lasDagstak('abc'), STANDARD_DAGSTAK);
  assert.equal(lasDagstak('12'), 12);
});

test('utan app är formuläret stängt, och ett fel hos GitHub ger 502', async () => {
  assert.equal((await skapaTipshanterare(delar({ skapa: null, antalIdag: null }).d)(anrop(giltigt()))).status, 503);
  const svar = await skapaTipshanterare(delar({ skapa: async () => { throw new Error('500'); } }).d)(anrop(giltigt()));
  assert.equal(svar.status, 502);
  assert.equal((await svar.json()).fel, 'github');
});

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });

test('appens JWT är signerad med nyckeln och giltig i högst tio minuter', () => {
  const jwt = appJwt('12345', privateKey, 1_700_000_000);
  const [huvud, kropp, signatur] = jwt.split('.');
  assert.ok(createVerify('RSA-SHA256').update(`${huvud}.${kropp}`).verify(publicKey, Buffer.from(signatur, 'base64url')));
  const p = JSON.parse(Buffer.from(kropp, 'base64url').toString());
  assert.equal(p.iss, '12345');
  assert.ok(p.exp - p.iat <= 600);
});

test('nyckeln läses som PEM, på en rad med \\n, eller kodad med base64', () => {
  assert.equal(lasNyckel(privateKey.replace(/\n/g, '\\n')), privateKey.trim());
  assert.equal(lasNyckel(Buffer.from(privateKey).toString('base64')), privateKey.trim());
});

test('appen byter JWT mot en token för bara repot och ärenden, och sparar den', async () => {
  const anropen = [];
  const hamta = async (url, init) => {
    anropen.push({ url, metod: init.method, auth: init.headers.authorization, body: init.body ? JSON.parse(init.body) : null });
    if (url.endsWith('/installation')) return Response.json({ id: 99 });
    if (url.includes('/access_tokens')) return Response.json({ token: 'ghs_prov', expires_at: new Date(Date.now() + 3600_000).toISOString() });
    if (url.endsWith('/issues')) return Response.json({ number: 321, html_url: 'https://github.com/opensverige/ai-kartan/issues/321' }, { status: 201 });
    if (url.includes('/search/issues')) return Response.json({ total_count: 3 });
    return new Response('nej', { status: 404 });
  };
  const gh = skapaGithub({ appId: '1', nyckel: privateKey, repo: 'opensverige/ai-kartan' }, hamta);
  assert.deepEqual(await gh.skapaArende('Lägg till: X', 'text', ['tips']), { nummer: 321, url: 'https://github.com/opensverige/ai-kartan/issues/321' });
  assert.equal(await gh.rakna('Skickat via formuläret', '2026-12-05'), 3);
  const token = anropen.find((a) => a.url.includes('/access_tokens'));
  assert.deepEqual(token.body, { repositories: ['ai-kartan'], permissions: { issues: 'write', metadata: 'read' } });
  assert.equal(anropen.filter((a) => a.url.includes('/access_tokens')).length, 1, 'token sparas mellan anropen');
  const arende = anropen.find((a) => a.url.endsWith('/issues'));
  assert.equal(arende.auth, 'Bearer ghs_prov');
  assert.deepEqual(arende.body, { title: 'Lägg till: X', body: 'text', labels: ['tips'] });
  const sok = decodeURIComponent(anropen.find((a) => a.url.includes('/search/issues')).url);
  assert.match(sok, /repo:opensverige\/ai-kartan is:issue created:>=2026-12-05 in:body "Skickat via formuläret"/);
});

test('ett fel från GitHub blir ett undantag, inte ett tyst lyckat ärende', async () => {
  const gh = skapaGithub({ appId: '1', nyckel: privateKey, repo: 'opensverige/ai-kartan' }, async () => new Response('nej', { status: 401 }));
  await assert.rejects(gh.skapaArende('t', 'k', []), /401/);
});
