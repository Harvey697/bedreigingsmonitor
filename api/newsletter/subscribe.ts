import nodemailer from 'nodemailer';

// Vercel Serverless Function: /api/newsletter/subscribe
const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Origin, X-Requested-With, Content-Type, Accept',
};

const cleanEnv = (val?: string): string =>
  (val || '').trim().replace(/^["']|["']$/g, '').trim();

async function sendConfirmationEmail(
  email: string,
  frequency: 'DAGELIJKS' | 'DIRECT_KRITIEK'
): Promise<{ sent: boolean; reason?: string }> {
  const freqLabel =
    frequency === 'DIRECT_KRITIEK'
      ? 'Direct bij kritieke cyberalerts'
      : 'Dagelijks overzicht van cyberdreigingen';
  const fromAddress =
    cleanEnv(process.env.SMTP_FROM) || 'Bedreigingsmonitor.nl <info@bedreigingsmonitor.nl>';
  const subject = 'Bevestiging aanmelding CTI-nieuwsbrief — Bedreigingsmonitor.nl';
  const textBody = [
    'Beste lezer,',
    '',
    'Hartelijk dank voor uw aanmelding voor de CTI-nieuwsbrief van Bedreigingsmonitor.nl.',
    '',
    `Gekozen frequentie: ${freqLabel}`,
    `Geregistreerd e-mailadres: ${email}`,
    '',
    'U ontvangt voortaan actuele meldingen over kritieke Nederlandse cyberaanvallen, ransomware-claims en NCSC-NL noodupdates.',
    '',
    'Bekijk het actuele overzicht op: https://bedreigingsmonitor.nl',
    'Uitschrijven of voorkeur aanpassen? Beantwoord deze e-mail of mail naar info@bedreigingsmonitor.nl.',
    '',
    'Met vriendelijke groet,',
    'Bedreigingsmonitor.nl',
  ].join('\n');

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;">
      <h2 style="margin:0 0 12px;color:#047857;font-size:20px;">Aanmelding Nieuwsbrief Bevestigd</h2>
      <p style="margin:0 0 14px;line-height:1.6;">Beste lezer,</p>
      <p style="margin:0 0 14px;line-height:1.6;">
        Hartelijk dank voor uw aanmelding voor de <strong>CTI-nieuwsbrief van Bedreigingsmonitor.nl</strong>.
      </p>
      <div style="background:#ffffff;border:1px solid #cbd5e1;border-radius:8px;padding:12px 16px;margin:0 0 16px;">
        <p style="margin:0 0 6px;font-size:14px;"><strong>E-mailadres:</strong> ${email}</p>
        <p style="margin:0;font-size:14px;"><strong>Frequentie:</strong> ${freqLabel}</p>
      </div>
      <p style="margin:0 0 16px;line-height:1.6;">
        U blijft op de hoogte van kritieke Nederlandse cyberaanvallen, ransomware-claims en NCSC-NL noodupdates.
      </p>
      <p style="margin:0 0 18px;">
        <a href="https://bedreigingsmonitor.nl" style="display:inline-block;background:#047857;color:#ffffff;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:8px;">Open Bedreigingsmonitor.nl</a>
      </p>
      <p style="margin:0;font-size:12px;color:#64748b;">
        Wilt u zich uitschrijven? Stuur een bericht naar <a href="mailto:info@bedreigingsmonitor.nl" style="color:#047857;">info@bedreigingsmonitor.nl</a>.
      </p>
    </div>
  `.trim();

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
          to: [email],
          reply_to: 'info@bedreigingsmonitor.nl',
          subject,
          text: textBody,
          html: htmlBody,
        }),
      });
      if (resendRes.ok) {
        return { sent: true };
      }
      return { sent: false, reason: 'RESEND_ERROR' };
    } catch {
      return { sent: false, reason: 'RESEND_NETWORK_ERROR' };
    }
  }

  const smtpPass = cleanEnv(process.env.SMTP_PASS);
  if (!smtpPass) {
    return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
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
      connectionTimeout: 8000,
    });

    await transporter.sendMail({
      from: fromAddress,
      to: email,
      replyTo: 'info@bedreigingsmonitor.nl',
      subject,
      text: textBody,
      html: htmlBody,
    });

    return { sent: true };
  } catch (err) {
    console.error('[Nieuwsbrief] SMTP verzendfout:', err);
    return { sent: false, reason: 'SMTP_SEND_FAILED' };
  }
}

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

    const emailResult = await sendConfirmationEmail(email, frequency);

    return new Response(
      JSON.stringify({
        success: true,
        emailSent: emailResult.sent,
        emailReason: emailResult.reason,
        subscriber: {
          email,
          frequency,
          subscribedAt: new Date().toISOString(),
        },
        message: emailResult.sent
          ? `U bent aangemeld! Er is een bevestigingsmail verstuurd naar ${email}.`
          : `Aanmelding bevestigd en opgeslagen voor ${email}.`,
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
