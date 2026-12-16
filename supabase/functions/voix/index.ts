// Enregistre les textes de l'appli avec la voix Hélène et range les MP3 dans le dossier public « voix ».
// Appelée chaque minute par une tâche planifiée qui s'arrête seule quand tout est fait.
// Ne peut enregistrer que les textes de la table voice_clips, une seule fois chacun.
import { createClient } from "npm:@supabase/supabase-js@2";
import { Mp3Encoder } from "npm:@breezystack/lamejs@1.2.7";

const TEXTS_URL = "https://code-de-la-route-ten.vercel.app/voix/textes.json";
const BATCH = 8;
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// Retire les blancs au début et à la fin, en gardant une petite marge.
function trim(pcm: Int16Array, rate: number) {
  const limit = 260, margin = Math.round(rate * 0.06);
  let a = 0, b = pcm.length - 1;
  while (a < b && Math.abs(pcm[a]) < limit) a++;
  while (b > a && Math.abs(pcm[b]) < limit) b--;
  return pcm.subarray(Math.max(0, a - margin), Math.min(pcm.length, b + margin * 2));
}

function toMp3(pcm: Int16Array, rate: number) {
  const enc = new Mp3Encoder(1, rate, 48);
  const out: Uint8Array[] = [];
  for (let i = 0; i < pcm.length; i += 1152) {
    const buf = enc.encodeBuffer(pcm.subarray(i, i + 1152));
    if (buf.length) out.push(new Uint8Array(buf));
  }
  const last = enc.flush();
  if (last.length) out.push(new Uint8Array(last));
  return new Blob(out, { type: "audio/mpeg" });
}

// La voix arrive en WAV ou en PCM brut 16 bits mono.
function readPcm(bytes: Uint8Array, type: string) {
  let start = 0, end = bytes.length, rate = Number(type.match(/rate=(\d+)/)?.[1] ?? 24000);
  if (String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF") {
    const v = new DataView(bytes.buffer, bytes.byteOffset);
    let p = 12;
    while (p + 8 <= bytes.length) {
      const id = String.fromCharCode(...bytes.subarray(p, p + 4));
      const size = v.getUint32(p + 4, true);
      if (id === "fmt ") rate = v.getUint32(p + 12, true);
      if (id === "data") { start = p + 8; end = Math.min(bytes.length, start + size); break; }
      p += 8 + size + (size % 2);
    }
  } else if (!/pcm|wav|octet|l16/i.test(type)) throw new Error(`format inattendu : ${type}`);
  const len = (end - start) & ~1;
  return { pcm: new Int16Array(bytes.slice(start, start + len).buffer), rate };
}

async function save(id: string, mp3: Blob) {
  const { error } = await db.storage.from("voix").upload(`${id}.mp3`, mp3, {
    contentType: "audio/mpeg", cacheControl: "31536000", upsert: true,
  });
  if (error) throw new Error(`stockage : ${error.message}`);
}

Deno.serve(async (req) => {
  const reply = (body: unknown, status = 200) => Response.json(body, { status });
  const { data: conf, error: confError } = await db.from("voice_job").select("token").single();
  if (confError) return reply({ error: confError.message }, 500);
  if (req.headers.get("x-voix-token") !== conf.token) return reply({ error: "refusé" }, 401);
  const { action = "run" } = await req.json().catch(() => ({}));

  if (action === "seed") {
    const rows = await (await fetch(TEXTS_URL, { cache: "no-store" })).json();
    for (let i = 0; i < rows.length; i += 1000) {
      const part = rows.slice(i, i + 1000).map(([id, text]: string[], k: number) => ({ id, text, rank: i + k }));
      const { error } = await db.from("voice_clips").upsert(part, { onConflict: "id", ignoreDuplicates: true });
      if (error) return reply({ error: error.message }, 500);
    }
    return reply({ textes: rows.length });
  }
  if (action === "selftest") {
    const pcm = Int16Array.from({ length: 24000 * 40 }, (_, i) => Math.sin(i / 9) * 9000);
    const t = Date.now();
    const mp3 = toMp3(trim(pcm, 24000), 24000);
    await save("test", mp3);
    return reply({ ms: Date.now() - t, octets: mp3.size });
  }

  const key = Deno.env.get("SPEKO_API_KEY")?.trim();
  if (!key) return reply({ attente: "clé absente" });
  const { data: clips, error } = await db.rpc("voice_claim", { n: BATCH });
  if (error) return reply({ error: error.message }, 500);

  let done = 0;
  for (const clip of clips) {
    try {
      const res = await fetch("https://api.speko.dev/v1/synthesize", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          text: clip.text,
          intent: { language: "fr-FR", optimizeFor: "accuracy" },
          voice: "Hélène",
          constraints: { allowedProviders: { tts: ["inworld:inworld-tts-2-flash"] } },
        }),
        signal: AbortSignal.timeout(40000),
      });
      if (!res.ok) {
        const message = `${res.status} ${(await res.text()).slice(0, 300)}`;
        // Clé refusée ou crédit épuisé : on remet tout en attente et on arrête la tâche.
        if (res.status === 401 || res.status === 402 || res.status === 403) {
          await db.rpc("voice_stop", { reason: message });
          return reply({ done, arret: message });
        }
        throw new Error(message);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const { pcm, rate } = readPcm(bytes, res.headers.get("content-type") ?? "");
      const voice = trim(pcm, rate);
      if (voice.length < rate * 0.15) throw new Error("son vide");
      await save(clip.id, toMp3(voice, rate));
      await db.from("voice_clips").update({ status: "done", seconds: voice.length / rate, error: null }).eq("id", clip.id);
      done++;
    } catch (e) {
      await db.from("voice_clips").update({ status: clip.tries >= 3 ? "error" : "pending", error: String(e).slice(0, 300) }).eq("id", clip.id);
    }
  }
  return reply({ done, sur: clips.length });
});
