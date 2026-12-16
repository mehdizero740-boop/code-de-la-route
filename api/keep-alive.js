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
    if (!response.ok) console.error("Supabase a répondu", response.status);
    return res
      .status(response.ok ? 200 : 502)
      .json({ ok: response.ok, supabaseStatus: response.status });
  } catch (error) {
    console.error("Supabase injoignable", error);
    return res.status(502).json({ ok: false, reason: "base injoignable" });
  }
}
