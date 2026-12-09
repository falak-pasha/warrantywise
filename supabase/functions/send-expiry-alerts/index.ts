// =====================================================================
// Edge Function: send-expiry-alerts
// Runs on Supabase's servers (not in the browser), once a day.
//
// 1. Finds products with alerts_on = true whose expiry date is
//    EXACTLY 30, 7 or 1 day(s) from today.
// 2. Sends the owner an email with Resend.
// 3. Writes a row in alert_log so the same email is never sent twice.
//
// Secrets it needs (set in Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY  – from resend.com
//   CRON_SECRET     – any long random password you invent
//   FROM_EMAIL      – optional, e.g. "WarrantyWise <alerts@yourdomain.com>"
//   APP_URL         – optional, your Netlify link (shown in the email)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are given automatically.
// =====================================================================

import { createClient } from "npm:@supabase/supabase-js@2";

const REMINDER_DAYS = [30, 7, 1];

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const CRON_SECRET = Deno.env.get("CRON_SECRET");
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") ?? "WarrantyWise <onboarding@resend.dev>";
const APP_URL = Deno.env.get("APP_URL") ?? "";

// The service role key can read ALL rows (it skips RLS).
// That's why it only lives here on the server, never in the website.
const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

// Today + N days as "YYYY-MM-DD" (UTC)
function dateInDays(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Make user text safe inside the HTML email
function escapeHtml(text: string): string {
  return String(text ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// Send ONE email through the Resend API
async function sendEmail(to: string, product: any, days: number) {
  const name = escapeHtml(product.name);
  const brand = product.brand ? ` (${escapeHtml(product.brand)})` : "";
  const when = days === 1 ? "tomorrow" : `in ${days} days`;

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto">
      <h2 style="color:#1e1b4b">Warranty<span style="color:#f97362">Wise</span></h2>
      <p>Hi,</p>
      <p>The warranty for <strong>${name}${brand}</strong> expires
         <strong>${when}</strong>, on <strong>${product.expiry_date}</strong>.</p>
      <p>If something is wrong with it, now is the time to contact the shop
         ${product.shop_name ? `(<strong>${escapeHtml(product.shop_name)}</strong>)` : ""}
         or the brand for a free repair.</p>
      ${APP_URL ? `<p><a href="${APP_URL}" style="background:#f97362;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none">Open WarrantyWise</a></p>` : ""}
      <p style="color:#6b7280;font-size:12px">You can turn off reminders for this product in its details panel.</p>
    </div>`;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to: [to],
      subject: `⏰ Warranty for ${product.name} expires ${when}`,
      html,
    }),
  });

  if (!response.ok) {
    throw new Error(`Resend error ${response.status}: ${await response.text()}`);
  }
}


Deno.serve(async (req) => {
  // ---- 1. Security: only callers who know CRON_SECRET may run this ----
  if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) {
    return json({ error: "Unauthorized" }, 401);
  }
  if (!RESEND_API_KEY) {
    return json({ error: "RESEND_API_KEY secret is not set" }, 500);
  }

  // Optional: send {"dryRun": true} to SEE what would be sent, without sending
  let dryRun = false;
  try {
    dryRun = (await req.json())?.dryRun === true;
  } catch { /* empty body is fine */ }

  // ---- 2. Which dates are exactly 30, 7, 1 days away? ----
  // e.g. { "2027-01-02": 30, "2026-12-10": 7, "2026-12-04": 1 }
  const dateToDays: Record<string, number> = {};
  for (const days of REMINDER_DAYS) dateToDays[dateInDays(days)] = days;

  const { data: products, error } = await supabase
    .from("products")
    .select("id, user_id, name, brand, shop_name, expiry_date")
    .eq("alerts_on", true)
    .in("expiry_date", Object.keys(dateToDays));

  if (error) return json({ error: error.message }, 500);

  const result = { checked: products.length, sent: [] as string[], skipped: [] as string[], errors: [] as string[] };
  const emailCache: Record<string, string | null> = {}; // user id → email

  for (const product of products) {
    const days = dateToDays[product.expiry_date];
    const label = `${product.name} (${days} days)`;

    // ---- 3. Find the owner's email address ----
    if (!(product.user_id in emailCache)) {
      const { data } = await supabase.auth.admin.getUserById(product.user_id);
      emailCache[product.user_id] = data?.user?.email ?? null;
    }
    const email = emailCache[product.user_id];
    if (!email) { result.errors.push(`${label}: owner has no email`); continue; }

    if (dryRun) { result.sent.push(`[dry run] ${label} → ${email}`); continue; }

    // ---- 4. Write the log row FIRST. The table has unique(product_id, days_before),
    //         so if this reminder was already sent, the insert fails → we skip.
    //         This makes double emails impossible, even if the function runs twice.
    const { data: logRow, error: logError } = await supabase
      .from("alert_log")
      .insert({ product_id: product.id, user_id: product.user_id, days_before: days })
      .select("id")
      .single();

    if (logError) {
      if (logError.code === "23505") result.skipped.push(`${label}: already sent`); // 23505 = duplicate
      else result.errors.push(`${label}: ${logError.message}`);
      continue;
    }

    // ---- 5. Send the email. If it fails, remove the log row so it can retry. ----
    try {
      await sendEmail(email, product, days);
      result.sent.push(`${label} → ${email}`);
    } catch (e) {
      await supabase.from("alert_log").delete().eq("id", logRow.id);
      result.errors.push(`${label}: ${(e as Error).message}`);
    }
  }

  console.log(JSON.stringify(result)); // visible in Supabase → Edge Functions → Logs
  return json(result);
});
