// Lecture à voix haute : d'abord la voix enregistrée (Hélène, fichiers MP3 hébergés sur Supabase),
// et si une question n'est pas enregistrée, la voix du téléphone.
import { clipId, toSpoken } from "./voiceText.js";
import { supabaseUrl } from "./supabaseClient.js";

const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
const phoneVoice = Boolean(synth && typeof window.SpeechSynthesisUtterance === "function");
export const speechSupported = phoneVoice || (typeof window !== "undefined" && typeof window.Audio === "function");

const KEY = "cdlr_voice";
export function isVoiceOn() {
  try { return speechSupported && localStorage.getItem(KEY) === "on"; } catch { return false; }
}
export function setVoiceOn(on) {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch {}
}

// On préfère une voix de femme, et on évite les voix « robot » de l'iPhone quand il y a mieux.
const WOMAN = /audrey|aur[eé]lie|marie|virginie|am[eé]lie|chantal|c[eé]line|denise|hortense|julie|[eé]lo[iï]se|vivienne|coralie|jacqueline|brigitte|jos[eé]phine|google fran[cç]ais|female|femme/i;
const MAN = /thomas|nicolas|daniel|paul|henri|claude|alain|antoine|jean|\bmale\b|homme/i;
const ROBOT = /eloquence|\b(eddy|flo|grand-?m[aè]re|grand-?p[eè]re|grandma|grandpa|reed|rocko|sandy|shelley|jacques)\b/i;
const ROBOT_WOMAN = /\b(flo|sandy|shelley)\b/i;

export function scoreVoice(v) {
  const id = `${v.name} ${v.voiceURI || ""}`;
  const robot = ROBOT.test(id);
  return (robot ? (ROBOT_WOMAN.test(id) ? 5 : 0) : 20) +
    (!robot && WOMAN.test(id) ? 10 : 0) -
    (!robot && MAN.test(id) ? 5 : 0) +
    (/premium|enhanced|améliorée|natural|google/i.test(id) ? 4 : 0) +
    (/^fr[-_]FR/i.test(v.lang) ? 3 : 0) +
    (v.default ? 1 : 0);
}

function frenchVoice() {
  const voices = synth.getVoices().filter((v) => /^fr/i.test(v.lang));
  return voices.sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] || null;
}
if (phoneVoice) synth.getVoices(); // lance le chargement de la liste des voix

// ---------- Voix enregistrée ----------
const CLIPS = supabaseUrl ? `${supabaseUrl}/storage/v1/object/public/voix/` : null;
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
const LOAD_TIMEOUT = 4000;
const PAUSE_SHORT = 180; // entre « Réponse A » et son texte
const PAUSE_LONG = 450; // entre deux réponses

let player = null;
function getPlayer() {
  if (!player && typeof window.Audio === "function") {
    player = new window.Audio();
    player.preload = "auto";
  }
  return player;
}

const clips = new Map(); // texte -> Promise<Blob|null>
function loadClip(text) {
  if (clips.has(text)) return clips.get(text);
  const load = fetch(`${CLIPS}${clipId(text)}.mp3`)
    .then((r) => (r.ok ? r.blob() : null))
    .catch(() => { clips.delete(text); return null; }); // hors ligne : on réessaiera
  clips.set(text, load);
  if (clips.size > 80) clips.delete(clips.keys().next().value);
  return load;
}
async function loadClips(texts) {
  if (!CLIPS || !getPlayer()) return null;
  const all = Promise.all(texts.map(loadClip)).then((b) => (b.every(Boolean) ? b : null));
  const late = new Promise((resolve) => setTimeout(() => resolve(null), LOAD_TIMEOUT));
  return Promise.race([all, late]);
}

// Charge d'avance la question suivante pour que la lecture démarre sans attente.
export function preloadSpeech(texts) {
  if (CLIPS && getPlayer()) texts.forEach(loadClip);
}

let current = 0;
let alive = []; // garde une référence : sinon certains navigateurs coupent la lecture
let guard = null;

export function stopSpeaking() {
  current += 1;
  clearTimeout(guard);
  alive = [];
  if (phoneVoice) synth.cancel();
  if (player) { player.onended = null; player.onerror = null; player.pause(); }
}

// Lit les phrases l'une après l'autre, puis appelle onEnd (une seule fois).
// Une phrase est un texte, ou un groupe de textes à enchaîner (["Réponse A", "Oui"]).
// onEnd est aussi appelé si la voix ne démarre pas ou se bloque.
export function speak(parts, onEnd = () => {}) {
  stopSpeaking();
  const groups = parts.map((p) => [].concat(p).filter(Boolean)).filter((g) => g.length > 0);
  if (!speechSupported || groups.length === 0) { onEnd(); return; }
  unlockPlayer(); // toujours pendant l'appui : iPhone refuse un son lancé plus tard
  const id = current;
  loadClips(groups.flat()).then((blobs) => {
    if (id !== current) return;
    if (blobs) playClips(id, groups, blobs, onEnd);
    else speakWithPhone(groups.map((g) => g.join(". ")), onEnd);
  });
}

function playClips(id, groups, blobs, onEnd) {
  const pauses = groups.flatMap((g) => g.map((_, i) => (i === g.length - 1 ? PAUSE_LONG : PAUSE_SHORT)));
  const audio = getPlayer();
  let url = null;
  const release = () => { if (url) URL.revokeObjectURL(url); url = null; };
  const finish = () => { if (id !== current) return; stopSpeaking(); release(); onEnd(); };
  const play = (i) => {
    if (id !== current) { release(); return; }
    release();
    url = URL.createObjectURL(blobs[i]);
    audio.onended = () => {
      if (id !== current) return;
      clearTimeout(guard);
      if (i === blobs.length - 1) finish();
      else guard = setTimeout(() => play(i + 1), pauses[i]);
    };
    audio.onerror = finish;
    audio.src = url;
    // Garde-fou : 48 kbit/s = 6 Ko par seconde de son.
    clearTimeout(guard);
    guard = setTimeout(finish, (blobs[i].size / 6000) * 1000 + 5000);
    const started = audio.play();
    started?.catch?.(() => {
      if (id !== current) return;
      if (i > 0) { finish(); return; }
      release();
      speakWithPhone(groups.map((g) => g.join(". ")), onEnd);
    });
  };
  play(0);
}

function speakWithPhone(parts, onEnd) {
  stopSpeaking();
  if (!phoneVoice) { onEnd(); return; }
  const id = current;
  const finish = () => {
    if (id !== current) return;
    clearTimeout(guard);
    current += 1;
    alive = [];
    onEnd();
  };
  const voice = frenchVoice();
  const texts = parts.map(toSpoken).filter(Boolean);
  if (texts.length === 0) { finish(); return; }
  const arm = (ms) => { clearTimeout(guard); guard = setTimeout(() => { if (id === current) { synth.cancel(); finish(); } }, ms); };

  alive = texts.map((text, i) => {
    const u = new window.SpeechSynthesisUtterance(text);
    u.lang = voice?.lang || "fr-FR";
    if (voice) u.voice = voice;
    u.onstart = () => { if (id === current) arm(6000 + text.length * 160); };
    u.onend = () => {
      if (id !== current) return;
      if (i === texts.length - 1) finish();
      else arm(4000);
    };
    u.onerror = () => finish();
    return u;
  });
  arm(4000);
  alive.forEach((u) => synth.speak(u));
}

// iPhone n'autorise le son qu'après un premier appui : on le débloque au premier geste.
let playerUnlocked = false;
function unlockPlayer() {
  const audio = getPlayer();
  if (!audio || playerUnlocked) return;
  audio.src = SILENCE;
  audio.play()?.then?.(() => { playerUnlocked = true; }, () => {});
}

export function unlockSpeechOnFirstTap() {
  if (!speechSupported) return () => {};
  const unlock = () => {
    document.removeEventListener("click", unlock, true);
    if (!isVoiceOn()) return;
    unlockPlayer();
    if (!phoneVoice || synth.speaking) return;
    const u = new window.SpeechSynthesisUtterance(" ");
    u.volume = 0;
    synth.speak(u);
  };
  document.addEventListener("click", unlock, true);
  return () => document.removeEventListener("click", unlock, true);
}
