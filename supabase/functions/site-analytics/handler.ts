const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'private, no-store',
  'Content-Type': 'application/json',
};
const respond = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers });

export type ReportFilter = { from: string; to: string; path: string };
type Dependencies = {
  authorize: (token: string) => Promise<401 | 403 | 200>;
  read: (filter: ReportFilter) => Promise<unknown>;
};

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function handleRequest(request: Request, { authorize, read }: Dependencies) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return respond({ error: 'Metode tidak didukung.' }, 405);
  const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return respond({ error: 'Silakan login kembali.' }, 401);

  try {
    const access = await authorize(token);
    if (access !== 200) return respond({ error: 'Akses Analitik Situs tidak tersedia.' }, access);
    const body = await request.json().catch(() => null);
    const { from, to, path } = body ?? {};
    if (!validDate(from) || !validDate(to) || from > to || Date.parse(to) - Date.parse(from) > 365 * 86400000
      || typeof path !== 'string' || path.length > 180
      || (path && !/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(path))) {
      return respond({ error: 'Filter laporan tidak valid.' }, 400);
    }
    return respond(await read({ from, to, path }));
  } catch {
    return respond({ error: 'Laporan GA4 belum dapat dimuat.' }, 503);
  }
}
