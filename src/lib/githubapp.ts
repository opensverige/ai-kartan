// GitHub-appen som skapar ärenden från formuläret på sajten. Appen har bara rätt till ärenden i
// ai-kartan, och nyckeln ligger i Vercels miljö, aldrig i repot. Utan beroenden: en JWT signeras
// med node:crypto, byts mot en installationstoken och sparas tills strax före den går ut.
// Se docs/tips-formular.md för hur appen sätts upp.

import { createSign } from 'node:crypto';

export interface Appuppgifter {
  /** Appens id, ett tal som står på appens sida på GitHub. */
  appId: string;
  /** Appens privata nyckel i PEM-form, eller samma sak kodad med base64. */
  nyckel: string;
  /** Repot som ärendena skapas i, som ägare/namn. */
  repo: string;
}

export interface Arende {
  nummer: number;
  url: string;
}

const API = 'https://api.github.com';
const TIDSGRANS_MS = 8000;

/** Nyckeln som PEM. Vercel kan ha fått den på en rad, med \n som text, eller kodad med base64. */
export function lasNyckel(varde: string): string {
  const text = varde.trim();
  if (text.includes('BEGIN')) return text.replace(/\\n/g, '\n').trim();
  return Buffer.from(text, 'base64').toString('utf8').trim();
}

const b64u = (text: string): string => Buffer.from(text).toString('base64url');

/** En JWT som appen själv, giltig i nio minuter. GitHub tillåter högst tio. */
export function appJwt(appId: string, pem: string, nuSek: number): string {
  const huvud = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const kropp = b64u(JSON.stringify({ iat: nuSek - 60, exp: nuSek + 540, iss: appId }));
  const signatur = createSign('RSA-SHA256').update(`${huvud}.${kropp}`).sign(pem).toString('base64url');
  return `${huvud}.${kropp}.${signatur}`;
}

export interface Github {
  skapaArende: (titel: string, kropp: string, etiketter: string[]) => Promise<Arende>;
  /** Antal öppna och stängda ärenden sedan datumet vars text innehåller frasen. */
  rakna: (fras: string, sedan: string) => Promise<number>;
}

export function skapaGithub(app: Appuppgifter, hamta: typeof fetch = fetch, nu: () => number = Date.now): Github {
  const pem = lasNyckel(app.nyckel);
  const repoNamn = app.repo.split('/')[1];
  let token: { varde: string; giltigTill: number } | null = null;

  async function anrop(stig: string, init: RequestInit, auth: string): Promise<unknown> {
    const svar = await hamta(`${API}${stig}`, {
      ...init,
      headers: {
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'opensverige-ai-kartan-tips',
        authorization: `Bearer ${auth}`,
        ...(init.body ? { 'content-type': 'application/json' } : {}),
      },
      signal: AbortSignal.timeout(TIDSGRANS_MS),
    });
    if (!svar.ok) throw new Error(`GitHub svarade ${svar.status} på ${stig.split('?')[0]}`);
    return svar.json();
  }

  async function installationstoken(): Promise<string> {
    if (token && token.giltigTill - nu() > 5 * 60 * 1000) return token.varde;
    const jwt = appJwt(app.appId, pem, Math.floor(nu() / 1000));
    const inst = (await anrop(`/repos/${app.repo}/installation`, { method: 'GET' }, jwt)) as { id: number };
    // Token begränsas till repot och till ärenden, även om appen skulle få fler rättigheter senare.
    const svar = (await anrop(
      `/app/installations/${inst.id}/access_tokens`,
      { method: 'POST', body: JSON.stringify({ repositories: [repoNamn], permissions: { issues: 'write', metadata: 'read' } }) },
      jwt,
    )) as { token: string; expires_at: string };
    token = { varde: svar.token, giltigTill: Date.parse(svar.expires_at) };
    return token.varde;
  }

  return {
    async skapaArende(titel, kropp, etiketter) {
      const auth = await installationstoken();
      const svar = (await anrop(
        `/repos/${app.repo}/issues`,
        { method: 'POST', body: JSON.stringify({ title: titel, body: kropp, labels: etiketter }) },
        auth,
      )) as { number: number; html_url: string };
      return { nummer: svar.number, url: svar.html_url };
    },
    async rakna(fras, sedan) {
      const auth = await installationstoken();
      const q = `repo:${app.repo} is:issue created:>=${sedan} in:body "${fras}"`;
      const svar = (await anrop(`/search/issues?per_page=1&q=${encodeURIComponent(q)}`, { method: 'GET' }, auth)) as { total_count: number };
      return svar.total_count;
    },
  };
}
