import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Only same-site paths: reject protocol-relative ("//evil.com") and
// backslash tricks, fall back to the dashboard.
function safeNext(next: string | null): string {
  if (next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\")) {
    return next;
  }
  return "/dashboard";
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = safeNext(url.searchParams.get("next"));

  // Behind a proxy (nginx / Vercel / ngrok / Cloudflare) the public origin lives in the
  // forwarded headers rather than the request URL. Only trust values that look
  // like a plain host / scheme — anything else (a spoofed header with a path,
  // credentials, or a weird scheme) falls back to the request URL.
  const rawForwardedHost = request.headers.get("x-forwarded-host");
  const rawForwardedProto = request.headers.get("x-forwarded-proto");
  const forwardedHost = rawForwardedHost ? rawForwardedHost.split(",")[0].trim() : null;
  const forwardedProto = rawForwardedProto ? rawForwardedProto.split(",")[0].trim() : null;
  const safeHost =
    forwardedHost && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(forwardedHost) ? forwardedHost : null;
  const safeProto = forwardedProto === "http" || forwardedProto === "https" ? forwardedProto : null;
  const host = safeHost || url.host;
  const proto = safeProto || url.protocol.replace(":", "");
  const origin = `${proto}://${host}`;

  if (code) {
    const supabase = createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const { data: account } = await supabase.rpc("get_my_account");
      const row = Array.isArray(account) ? account[0] : account;
      if (row && row.username_confirmed === false) {
        return NextResponse.redirect(
          `${origin}/onboarding/username?next=${encodeURIComponent(next)}`
        );
      }
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(`${origin}/sign-in?error=oauth`);
}
