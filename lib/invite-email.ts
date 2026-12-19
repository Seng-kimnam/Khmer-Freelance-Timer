type InviteEmail = {
  recipient: string;
  inviteeRole: string;
  inviterName: string;
  companyName: string;
  inviteUrl: string;
};

export async function sendInviteEmail({
  recipient,
  inviteeRole,
  inviterName,
  companyName,
  inviteUrl,
}: InviteEmail): Promise<string | null> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.ALERT_FROM_EMAIL;
  if (!apiKey || !from) {
    return "Email delivery is not configured. Copy and share the invitation link instead.";
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [recipient],
        subject: `You are invited to join ${companyName}`,
        text: [
          `Hello,`,
          ``,
          `${inviterName} invited you to join ${companyName} as a ${inviteeRole}.`,
          `Accept the invitation using the link below:`,
          inviteUrl,
          ``,
          `This link expires in seven days and can only be used by ${recipient}.`,
        ].join("\n"),
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) {
      console.error("Resend rejected an invitation email.", response.status);
      return "Email delivery failed. Copy and share the invitation link instead.";
    }
    return null;
  } catch (error) {
    console.error("Could not send an invitation email.", error);
    return "Email delivery failed. Copy and share the invitation link instead.";
  }
}
