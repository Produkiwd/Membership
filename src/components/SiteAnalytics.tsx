import { useEffect, useRef, type SyntheticEvent } from 'react';
import { supabase } from '../lib/supabase';
import dashboard from './site-analytics.html?raw';

async function readPreviewReport(body: { from: string; to: string; path: string }) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { data: null, error: { context: { status: 401 } } };
  const response = await fetch('/__site-analytics', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) return { data: null, error: { context: { status: response.status } } };
  return { data: await response.json(), error: null };
}

export default function SiteAnalytics({ preview }: { preview: boolean }) {
  const connection = useRef<MessagePort>(null);
  useEffect(() => () => connection.current?.close(), []);

  function connect(event: SyntheticEvent<HTMLIFrameElement>) {
    const frame = event.currentTarget.contentWindow;
    if (preview || !frame) return;
    connection.current?.close();
    const channel = new MessageChannel();
    connection.current = channel.port1;
    channel.port1.onmessage = async ({ data }) => {
      const { from, to, path } = data ?? {};
      try {
        const body = { from, to, path };
        const { data: report, error } = import.meta.env.DEV && import.meta.env.VITE_SITE_ANALYTICS_LOCAL === '1'
          ? await readPreviewReport(body)
          : await supabase.functions.invoke('site-analytics', { body });
        if (error) {
          const denied = [401, 403].includes(error.context?.status);
          channel.port1.postMessage({ error: denied ? 'Akses Analitik Situs hanya tersedia untuk akun Internal yang aktif.' : 'Laporan GA4 belum dapat dimuat.' });
          return;
        }
        channel.port1.postMessage({ report });
      } catch {
        channel.port1.postMessage({ error: 'Laporan GA4 belum dapat dimuat.' });
      }
    };
    frame.postMessage('site-analytics', '*', [channel.port2]);
  }

  return (
    <iframe
      title="Analitik Situs · sinau.tech"
      sandbox="allow-scripts allow-forms"
      srcDoc={preview ? dashboard.replace('<body>', '<body data-preview>') : dashboard}
      onLoad={connect}
      className="block h-[85dvh] min-h-[36rem] w-full border-0 bg-[#F7F9FC]"
    />
  );
}
