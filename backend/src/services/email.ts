import { env } from "../config/env.js";

export async function sendPasswordResetEmail(to: string, token: string): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    return false;
  }

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #141413; background: #FAFAF8; border: 1px solid #E8E6E1; border-radius: 8px;">
      <p style="font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: #D94E1F; margin: 0 0 8px;">Twiggy Genie Security</p>
      <h2 style="margin: 0 0 12px; font-size: 20px;">Password Reset Code</h2>
      <p style="font-size: 14px; line-height: 1.5; color: #57534E; margin: 0 0 16px;">
        Use this single-use reset token within <strong>10 minutes</strong> to set a new password for your account:
      </p>
      <div style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 15px; font-weight: 600; background: #FFFFFF; border: 1px solid #E8E6E1; border-radius: 6px; padding: 12px 14px; word-break: break-all; text-align: center;">
        ${token}
      </div>
      <p style="font-size: 12px; color: #78716C; margin: 16px 0 0;">
        If you did not request this, you can safely ignore this email.
      </p>
    </div>
  `;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.RESEND_FROM_EMAIL,
      to: [to],
      subject: "Your Twiggy Genie password reset token (10-min expiry)",
      html,
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    console.error(`Resend email failed (${response.status}):`, body);
    throw new Error("Could not deliver password reset email");
  }

  return true;
}
