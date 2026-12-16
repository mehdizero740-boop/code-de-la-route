// Appelé une fois par jour par Vercel (voir vercel.json).
// Fait une petite lecture dans la base pour limiter le risque de mise en pause
// du projet Supabase gratuit. Ne renvoie aucune donnée des utilisateurs.
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) {
    return res.status(500).json({ ok: false, reason: "configuration manquante" });
  }

  try {
    const endpoint = new URL("/rest/v1/question_stats?select=question_id&limit=1", url);
    const response = await fetch(endpoint, {
      headers: { apikey: key },
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      return res.status(200).json({ ok: true, supabaseStatus: response.status });
    }

    // Seuls le code et le message d'erreur sont renvoyés, jamais la clé.
    const detail = await response.json().catch(() => ({}));
    console.error("Supabase a répondu", response.status, detail);
    return res.status(502).json({
      ok: false,
      supabaseStatus: response.status,
      code: detail.code ?? null,
      message: detail.message ?? null,
    });
  } catch (error) {
    console.error("Supabase injoignable", error);
    return res.status(502).json({ ok: false, reason: "base injoignable" });
  }
}
