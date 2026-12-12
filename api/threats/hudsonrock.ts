// Vercel Serverless Function: /api/threats/hudsonrock
// Live proxy naar Hudson Rock Cavalier Infostealer OSINT API voor Nederlandse bedrijfsdomeinen

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Origin, X-Requested-With, Content-Type, Accept',
};

function sanitizeDomainInput(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .split(':')[0];
  return cleaned;
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const rawDomain = url.searchParams.get('domain') || '';
    const domain = sanitizeDomainInput(rawDomain);

    if (!domain || !/^[a-z0-9][a-z0-9.-]{1,120}\.[a-z]{2,12}$/.test(domain)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Voer een geldig domein in (bijv. philips.com of bedrijf.nl).',
        }),
        {
          status: 400,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
        }
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    const upstreamRes = await fetch(
      `https://cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-domain?domain=${encodeURIComponent(domain)}`,
      {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Bedreigingsmonitor-NL-CTI/3.0',
        },
      }
    );
    clearTimeout(timer);

    if (!upstreamRes.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Hudson Rock Cavalier API gaf status ${upstreamRes.status} terug voor ${domain}.`,
        }),
        {
          status: 502,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
        }
      );
    }

    const data = (await upstreamRes.json()) as any;
    const employeeUrls = Array.isArray(data?.data?.employees_urls)
      ? data.data.employees_urls.slice(0, 8)
      : [];
    const clientUrls = Array.isArray(data?.data?.clients_urls)
      ? data.data.clients_urls.slice(0, 6)
      : [];
    const stealers = Array.isArray(data?.stealers)
      ? data.stealers.slice(0, 6).map((s: any) => ({
          family: s?.stealer_family || 'Infostealer',
          dateCompromised: s?.date_compromised || null,
          operatingSystem: s?.operating_system || null,
        }))
      : [];

    return new Response(
      JSON.stringify({
        success: true,
        domain,
        total: Number(data?.total || 0),
        employees: Number(data?.employees || 0),
        users: Number(data?.users || 0),
        thirdParties: Number(data?.third_parties || 0),
        employeeUrls,
        clientUrls,
        stealers,
        checkedAt: new Date().toISOString(),
      }),
      {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=120',
        },
      }
    );
  } catch {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Kon de Hudson Rock Cavalier API tijdelijk niet bereiken.',
      }),
      {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
      }
    );
  }
}
