import nodemailer from 'nodemailer';
import { buildDailyNewsletterDigest } from '../../src/utils/newsletterDigest.ts';

// Vercel Serverless Function & Cron Target: /api/newsletter/send-daily
const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Origin, X-Requested-With, Content-Type, Accept, Authorization',
};

const cleanEnv = (val?: string): string =>
  (val || '').trim().replace(/^["']|["']$/g, '').trim();

async function fetchLiveSnapshot(requestUrl: string): Promise<{ liveThreats: any[]; dtnStatus: any }> {
  try {
    const origin = new URL(requestUrl).origin;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(`${origin}/api/threats/live-sync`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      return {
        liveThreats: Array.isArray(data?.liveThreats) ? data.liveThreats : [],
        dtnStatus: data?.dtnStatus || null,
      };
    }
  } catch {
    // fallback
  }
  return { liveThreats: [], dtnStatus: null };
}

async function fetchResendAudienceContacts(): Promise<Array<{ email: string; frequency: 'DAGELIJKS' | 'DIRECT_KRITIEK' }>> {
  const resendApiKey = cleanEnv(process.env.RESEND_API_KEY);
  const audienceId = cleanEnv(process.env.RESEND_AUDIENCE_ID);
  if (!resendApiKey || !audienceId) return [];
  try {
    const res = await fetch(`https://api.resend.com/audiences/${audienceId}/contacts`, {
      headers: { Authorization: `Bearer ${resendApiKey}` },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: Array<{ email?: string; first_name?: string; unsubscribed?: boolean }> };
    return (data.data || [])
      .filter((c) => c.email && !c.unsubscribed)
      .map((c) => ({
        email: String(c.email).trim().toLowerCase(),
        frequency: c.first_name === 'DIRECT_KRITIEK' ? 'DIRECT_KRITIEK' : 'DAGELIJKS',
      }));
  } catch {
    return [];
  }
}

async function sendEmailTransport(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ sent: boolean; reason?: string; errorDetail?: string }> {
  const fromAddress =
    cleanEnv(process.env.SMTP_FROM) || 'Bedreigingsmonitor.nl <info@bedreigingsmonitor.nl>';
  const resendApiKey = cleanEnv(process.env.RESEND_API_KEY);

  if (resendApiKey) {
    try {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [params.to],
          reply_to: 'info@bedreigingsmonitor.nl',
          subject: params.subject,
          text: params.text,
          html: params.html,
        }),
      });
      if (resendRes.ok) return { sent: true };
      const errTxt = await resendRes.text().catch(() => '');
      return { sent: false, reason: 'RESEND_ERROR', errorDetail: `Resend HTTP ${resendRes.status}: ${errTxt.slice(0, 180)}` };
    } catch (err: any) {
      return { sent: false, reason: 'RESEND_NETWORK_ERROR', errorDetail: err?.message || 'Resend netwerkfout' };
    }
  }

  const smtpPass = cleanEnv(process.env.SMTP_PASS);
  if (!smtpPass) {
    return {
      sent: false,
      reason: 'SMTP_NOT_CONFIGURED',
      errorDetail: 'RESEND_API_KEY en SMTP_PASS ontbreken in Vercel Environment Variables.',
    };
  }

  const smtpHost = cleanEnv(process.env.SMTP_HOST) || 'mail.mijndomein.nl';
  const smtpPort = Number(cleanEnv(process.env.SMTP_PORT) || 465);
  const smtpUser = cleanEnv(process.env.SMTP_USER) || 'info@bedreigingsmonitor.nl';

  try {
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: { user: smtpUser, pass: smtpPass },
      connectionTimeout: 9000,
    });
    await transporter.sendMail({
      from: fromAddress,
      to: params.to,
      replyTo: 'info@bedreigingsmonitor.nl',
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
    return { sent: true };
  } catch (err: any) {
    return { sent: false, reason: 'SMTP_SEND_FAILED', errorDetail: err?.message || 'SMTP fout' };
  }
}

async function handleRequest(request: Request) {
  const url = new URL(request.url);
  const body = request.method === 'POST' ? ((await request.json().catch(() => ({}))) as any) : {};
  const email = String(body.email || url.searchParams.get('email') || '').trim().toLowerCase();
  const previewOnly = body.previewOnly === true || url.searchParams.get('preview') === '1';

  const cronSecret = cleanEnv(process.env.CRON_SECRET);
  const authHeader = request.headers.get('authorization') || '';
  if (!previewOnly && !email && cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return new Response(JSON.stringify({ success: false, error: 'Ongeldige cron-autorisatie.' }), {
      status: 401,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const resendApiKey = cleanEnv(process.env.RESEND_API_KEY);
  const smtpPass = cleanEnv(process.env.SMTP_PASS);
  const mailConfigured = Boolean(resendApiKey || smtpPass);
  const provider = resendApiKey ? 'resend' : smtpPass ? 'smtp' : 'none';

  const { liveThreats, dtnStatus } = await fetchLiveSnapshot(request.url);
  const preview = buildDailyNewsletterDigest({
    threats: liveThreats,
    dtnStatus,
    recipientEmail: email || undefined,
    frequency: 'DAGELIJKS',
  });

  if (previewOnly) {
    return new Response(
      JSON.stringify({
        success: true,
        mailConfigured,
        provider,
        sentCount: 0,
        preview,
      }),
      { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  if (!mailConfigured) {
    return new Response(
      JSON.stringify({
        success: false,
        mailConfigured: false,
        provider: 'none',
        reason: 'SMTP_NOT_CONFIGURED',
        errorDetail: 'RESEND_API_KEY en SMTP_PASS ontbreken in Vercel Environment Variables.',
        sentCount: 0,
        preview,
      }),
      { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  let targets: Array<{ email: string; frequency: 'DAGELIJKS' | 'DIRECT_KRITIEK' }> = [];
  if (email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return new Response(JSON.stringify({ success: false, error: 'Vul een geldig e-mailadres in.' }), {
        status: 400,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    targets = [{ email, frequency: 'DAGELIJKS' }];
  } else {
    targets = (await fetchResendAudienceContacts()).filter((c) => c.frequency === 'DAGELIJKS');
  }

  let sentCount = 0;
  const failures: Array<{ email: string; reason?: string; errorDetail?: string }> = [];

  for (const sub of targets) {
    const digest = buildDailyNewsletterDigest({
      threats: liveThreats,
      dtnStatus,
      recipientEmail: sub.email,
      frequency: sub.frequency,
    });
    const mailRes = await sendEmailTransport({
      to: sub.email,
      subject: digest.subject,
      text: digest.textBody,
      html: digest.htmlBody,
    });
    if (mailRes.sent) {
      sentCount++;
    } else {
      failures.push({ email: sub.email, reason: mailRes.reason, errorDetail: mailRes.errorDetail });
    }
  }

  return new Response(
    JSON.stringify({
      success: sentCount > 0 || targets.length === 0,
      mailConfigured: true,
      provider,
      sentCount,
      targetCount: targets.length,
      failures,
      reason: failures[0]?.reason,
      errorDetail: failures[0]?.errorDetail,
      preview,
    }),
    { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } }
  );
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request) {
  return handleRequest(request);
}

export async function POST(request: Request) {
  return handleRequest(request);
}
