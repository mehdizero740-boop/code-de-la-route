// Nom du fichier audio d'un texte : si le texte change, le nom change aussi,
// donc un enregistrement périmé n'est jamais lu.
export function clipId(text) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

// Les abréviations sont mal lues par certaines voix.
const WORDS = new Set(["STOP", "SAMU", "LOM", "ADEME", "ONISR", "LED", "PAS", "ADAS", "AVAS"]);
export function toSpoken(text) {
  return text
    .replace(/(\d)[ \u00a0\u202f](?=\d{3}(?!\d))/g, "$1")
    .replace(/\b(\d+)\/10e\b/g, "$1 dixièmes")
    .replace(/°\s?C\b/g, " degrés")
    .replace(/\s?\+\s?/g, " plus ")
    .replace(/50\/50/g, "cinquante-cinquante")
    .replace(/([a-zé]{3,})\/([a-zé]{3,})/g, "$1 ou $2")
    .replace(/\b(\d+)\s?x\s?(\d+)\b/g, "$1 fois $2")
    .replace(/(\d)\s?%/g, "$1 pour cent")
    .replace(/\b([01])\s?€/g, "$1 euro")
    .replace(/€/g, "euros")
    .replace(/\b(\d{1,2})h(\d{2})?\b/g, (_, h, m) => `${h} heures${m ? ` ${m}` : ""}`)
    .replace(/(\d)e\b/g, "$1ème")
    .replace(/\bCO2\b/g, "C O 2")
    .replace(/\bn°\s?/g, "numéro ")
    .replace(/\b([A-Z]{1,3})(\d+)(?:-(\d+))?\b/g, (_, l, a, b) => `${l} ${a}${b ? ` ${b}` : ""}`)
    .replace(/\b[A-Z]{2,5}\b/g, (w) => (WORDS.has(w) ? w.toLowerCase() : w.split("").join(" ")))
    .replace(/\s*\(([^()]*)\)/g, ", $1,")
    .replace(/km\/h/g, "kilomètres heure")
    .replace(/mg\/l/gi, "milligramme par litre")
    .replace(/g\/l/gi, "gramme par litre")
    .replace(/cm³|cm3/g, "centimètres cubes")
    .replace(/\bcm\b/g, "centimètres")
    .replace(/(\d)\s?kg\b/g, "$1 kilos")
    .replace(/(\d)\s?m(?![\wà-ÿ'’])/g, "$1 mètres")
    .replace(/(\d)\s?mm\b/g, "$1 millimètres")
    .replace(/(\d)\s?t(?![\wà-ÿ'’])/g, "$1 tonnes")
    .replace(/(\d)\s?km\b/g, "$1 kilomètres")
    .replace(/[«»"“”]/g, "")
    .replace(/\s--\s/g, ", ")
    .replace(/\s+/g, " ")
    .replace(/ ,/g, ",")
    .replace(/,+\s*([,.;:?!])/g, "$1")
    .trim();
}
