import { formatCambodiaDateTime } from "@/lib/time-format";

type TimeAlertEmail = {
  recipients: string[];
  freelancerName: string;
  projectName: string;
  event: "started" | "stopped";
  occurredAt: Date;
};

export async function sendTimeAlertEmail({
  recipients,
  freelancerName,
  projectName,
  event,
  occurredAt,
}: TimeAlertEmail): Promise<string | null> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.ALERT_FROM_EMAIL;
  if (!apiKey || !from) {
    return "Email alerts need RESEND_API_KEY and ALERT_FROM_EMAIL; in-app alerts are available.";
  }

  const action = event === "started" ? "started tracking" : "stopped tracking";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: recipients,
        subject: `${freelancerName} ${action}`,
        text: `${freelancerName} ${action} time for ${projectName} at ${formatCambodiaDateTime(occurredAt)}.`,
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) {
      console.error("Resend rejected a time activity email.", response.status);
      return "Email delivery failed; the in-app alert is still available.";
    }
    return null;
  } catch (error) {
    console.error("Could not send a time activity email.", error);
    return "Email delivery failed; the in-app alert is still available.";
  }
}
