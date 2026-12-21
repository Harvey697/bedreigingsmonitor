// Vercel Serverless Function: /api/newsletter/status
const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Origin, X-Requested-With, Content-Type, Accept',
};

const cleanEnv = (val?: string): string =>
  (val || '').trim().replace(/^["']|["']$/g, '').trim();

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  const resendApiKey = cleanEnv(process.env.RESEND_API_KEY);
  const smtpPass = cleanEnv(process.env.SMTP_PASS);
  const mailConfigured = Boolean(resendApiKey || smtpPass);
  return new Response(
    JSON.stringify({
      success: true,
      mailConfigured,
      provider: resendApiKey ? 'resend' : smtpPass ? 'smtp' : 'none',
      audienceConfigured: Boolean(cleanEnv(process.env.RESEND_AUDIENCE_ID)),
      dailySchedule: 'Dagelijks om 07:00 UTC (08:00 CET / 09:00 CEST)',
    }),
    {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
      },
    }
  );
}
