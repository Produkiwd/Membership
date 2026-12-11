import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.50.2';
import { GoogleAuth } from 'npm:google-auth-library@9.15.1';
import { handleRequest, type ReportFilter } from './handler.ts';

const property = 'https://analyticsdata.googleapis.com/v1beta/properties/541406942:batchRunReports';
const events = ['coba_selesai', 'klik_aif_connect', 'daftar_weekly', 'artikel_ke_perpustakaan', 'artikel_selesai'];
const list = (fieldName: string, values: string[]) => ({ filter: { fieldName, inListFilter: { values, caseSensitive: true } } });
type ReportRow = { dimensionValues: { value: string }[]; metricValues: { value: string }[] };
let google: GoogleAuth | undefined;

async function authorize(token: string) {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !key) throw new Error('Supabase belum dikonfigurasi.');
  const client = createClient(url, key, {
    global: { headers: { Authorization: 'Bearer ' + token } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: identity, error: identityError } = await client.auth.getUser(token);
  if (identityError || !identity.user) return 401 as const;

  // Reuse the rule for the active Internal tier, including program and membership expiry.
  const { data, error } = await client.rpc('membership_can_read_module_v2', { p_module_id: 'internal-1' });
  if (error) throw error;
  return data === true ? 200 as const : 403 as const;
}

export async function readReport({ from, to, path }: ReportFilter) {
  if (!google) {
    const credentials = Deno.env.get('SINAU_GA4_SERVICE_ACCOUNT_JSON');
    if (!credentials) throw new Error('GA4 belum dikonfigurasi.');
    google = new GoogleAuth({ credentials: JSON.parse(credentials), scopes: ['https://www.googleapis.com/auth/analytics.readonly'] });
  }
  const client = await google.getClient();
  const common = [list('hostName', ['sinau.tech', 'www.sinau.tech'])];
  if (path) common.push(list('pagePath', path === '/' ? ['/'] : [path, path + '/']));
  const build = (name: string, metric: string, filter: ReturnType<typeof list>) => ({
    dateRanges: [{ startDate: from, endDate: to }],
    dimensions: [{ name }],
    metrics: [{ name: metric }],
    dimensionFilter: { andGroup: { expressions: [...common, filter] } },
  });
  const { data } = await client.request<{ reports: { rows?: ReportRow[] }[] }>({
    url: property,
    method: 'POST',
    timeout: 15000,
    data: {
      requests: [
        build('eventName', 'eventCount', list('eventName', events)),
        build('date', 'activeUsers', list('newVsReturning', ['returning'])),
      ],
    },
  });
  const [counts, daily] = data.reports;
  const returning = (daily.rows ?? []).map(row => {
    const date = row.dimensionValues[0].value;
    return { date: date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6), users: Number(row.metricValues[0].value) };
  }).sort((a, b) => a.date.localeCompare(b.date));
  return {
    mode: 'ga4',
    eventCounts: Object.fromEntries((counts.rows ?? []).map(row => [row.dimensionValues[0].value, Number(row.metricValues[0].value)])),
    returning,
  };
}

if (import.meta.main || Deno.env.get('SITE_ANALYTICS_LOCAL') !== '1') {
  const serve = (request: Request) => handleRequest(request, { authorize, read: readReport });
  if (Deno.env.get('SITE_ANALYTICS_LOCAL') === '1') {
    Deno.serve({ hostname: '127.0.0.1', port: 8921 }, serve);
  } else {
    Deno.serve(serve);
  }
}
