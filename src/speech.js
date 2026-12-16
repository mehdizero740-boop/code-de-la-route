// Lecture à voix haute avec la voix du téléphone (gratuit, sans compte ni serveur).
const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
export const speechSupported = Boolean(synth && typeof window.SpeechSynthesisUtterance === "function");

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
if (speechSupported) synth.getVoices(); // lance le chargement de la liste des voix

// Les abréviations sont mal lues par certaines voix.
export function toSpoken(text) {
  return text
    .replace(/km\/h/g, "kilomètres heure")
    .replace(/mg\/l/gi, "milligramme par litre")
    .replace(/g\/l/gi, "gramme par litre")
    .replace(/cm³|cm3/g, "centimètres cubes")
    .replace(/\bcm\b/g, "centimètres")
    .replace(/(\d)\s?kg\b/g, "$1 kilos")
    .replace(/(\d)\s?m\b(?!['’])/g, "$1 mètres")
    .replace(/[«»]/g, "")
    .replace(/\s--\s/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

let current = 0;
let alive = []; // garde une référence : sinon certains navigateurs coupent la lecture
let guard = null;

export function stopSpeaking() {
  current += 1;
  clearTimeout(guard);
  alive = [];
  if (speechSupported) synth.cancel();
}

// Lit les phrases l'une après l'autre, puis appelle onEnd (une seule fois).
// onEnd est aussi appelé si la voix ne démarre pas ou se bloque.
export function speak(parts, onEnd = () => {}) {
  if (!speechSupported) { onEnd(); return; }
  stopSpeaking();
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

// iPhone n'autorise la voix qu'après un premier appui : on la débloque au premier geste.
export function unlockSpeechOnFirstTap() {
  if (!speechSupported) return () => {};
  const unlock = () => {
    document.removeEventListener("click", unlock, true);
    if (!isVoiceOn() || synth.speaking) return;
    const u = new window.SpeechSynthesisUtterance(" ");
    u.volume = 0;
    synth.speak(u);
  };
  document.addEventListener("click", unlock, true);
  return () => document.removeEventListener("click", unlock, true);
}
