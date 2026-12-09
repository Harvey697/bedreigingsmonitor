// Vercel Serverless Function: /api/newsletter/subscribe
const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Origin, X-Requested-With, Content-Type, Accept',
};

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      email?: string;
      frequency?: string;
    };

    const email = String(body.email || '').trim().toLowerCase();
    const frequency = body.frequency === 'DIRECT_KRITIEK' ? 'DIRECT_KRITIEK' : 'DAGELIJKS';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Vul een geldig e-mailadres in.',
        }),
        {
          status: 400,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': 'application/json; charset=utf-8',
          },
        }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        subscriber: {
          email,
          frequency,
          subscribedAt: new Date().toISOString(),
        },
        message: 'U bent aangemeld voor de Bedreigingsmonitor.nl nieuwsbrief.',
      }),
      {
        status: 201,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
        },
      }
    );
  } catch {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Aanmelding kon niet worden verwerkt.',
      }),
      {
        status: 500,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
        },
      }
    );
  }
}
