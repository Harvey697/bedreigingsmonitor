import nodemailer from 'nodemailer';
import { buildDailyNewsletterDigest } from '../../src/utils/newsletterDigest.ts';

// Vercel Serverless Function: /api/newsletter/subscribe
const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Origin, X-Requested-With, Content-Type, Accept',
};

const cleanEnv = (val?: string): string =>
  (val || '').trim().replace(/^["']|["']$/g, '').trim();

async function fetchLiveSnapshotForRequest(requestUrl: string): Promise<{ liveThreats: any[]; dtnStatus: any }> {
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
    // fallback to built-in DTN summary
  }
  return { liveThreats: [], dtnStatus: null };
}

async function saveContactToResendAudience(email: string, frequency: 'DAGELIJKS' | 'DIRECT_KRITIEK'): Promise<boolean> {
  const resendApiKey = cleanEnv(process.env.RESEND_API_KEY);
  const audienceId = cleanEnv(process.env.RESEND_AUDIENCE_ID);
  if (!resendApiKey || !audienceId) return false;
  try {
    const res = await fetch(`https://api.resend.com/audiences/${audienceId}/contacts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        first_name: frequency,
        unsubscribed: false,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function sendDigestEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ sent: boolean; mailConfigured: boolean; provider: 'resend' | 'smtp' | 'none'; reason?: string; errorDetail?: string }> {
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
      if (resendRes.ok) {
        return { sent: true, mailConfigured: true, provider: 'resend' };
      }
      const errTxt = await resendRes.text().catch(() => '');
      return {
        sent: false,
        mailConfigured: true,
        provider: 'resend',
        reason: 'RESEND_ERROR',
        errorDetail: `Resend HTTP ${resendRes.status}: ${errTxt.slice(0, 180)}`,
      };
    } catch (err: any) {
      return {
        sent: false,
        mailConfigured: true,
        provider: 'resend',
        reason: 'RESEND_NETWORK_ERROR',
        errorDetail: err?.message || 'Netwerkfout naar api.resend.com',
      };
    }
  }

  const smtpPass = cleanEnv(process.env.SMTP_PASS);
  if (!smtpPass) {
    return {
      sent: false,
      mailConfigured: false,
      provider: 'none',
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
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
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

    return { sent: true, mailConfigured: true, provider: 'smtp' };
  } catch (err: any) {
    console.error('[Nieuwsbrief] SMTP verzendfout:', err);
    return {
      sent: false,
      mailConfigured: true,
      provider: 'smtp',
      reason: 'SMTP_SEND_FAILED',
      errorDetail: err?.message || 'SMTP verbinding of authenticatie mislukt',
    };
  }
}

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

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      email?: string;
      frequency?: string;
    };

    const email = String(body.email || '').trim().toLowerCase();
    const frequency: 'DAGELIJKS' | 'DIRECT_KRITIEK' =
      body.frequency === 'DIRECT_KRITIEK' ? 'DIRECT_KRITIEK' : 'DAGELIJKS';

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

    const [{ liveThreats, dtnStatus }, audienceSaved] = await Promise.all([
      fetchLiveSnapshotForRequest(request.url),
      saveContactToResendAudience(email, frequency),
    ]);

    const digest = buildDailyNewsletterDigest({
      threats: liveThreats,
      dtnStatus,
      recipientEmail: email,
      frequency,
      isConfirmationIncluded: true,
    });

    const emailResult = await sendDigestEmail({
      to: email,
      subject: digest.subject,
      text: digest.textBody,
      html: digest.htmlBody,
    });

    return new Response(
      JSON.stringify({
        success: true,
        mailConfigured: emailResult.mailConfigured,
        provider: emailResult.provider,
        audienceSaved,
        emailSent: emailResult.sent,
        emailReason: emailResult.reason,
        emailErrorDetail: emailResult.errorDetail,
        subscriber: {
          email,
          frequency,
          subscribedAt: new Date().toISOString(),
        },
        preview: digest,
        message: emailResult.sent
          ? `U bent aangemeld! Het bevestigingsbericht mét het actuele dagoverzicht is direct verstuurd naar ${email}.`
          : emailResult.mailConfigured
          ? `Aanmelding ontvangen voor ${email}, maar verzenden mislukte (${emailResult.reason || 'MAIL_ERROR'}).`
          : `Aanmelding lokaal opgeslagen voor ${email}, maar er kan nog geen e-mail verstuurd worden omdat RESEND_API_KEY of SMTP_PASS nog niet in Vercel Environment Variables staat.`,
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
