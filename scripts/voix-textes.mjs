// Liste des textes à enregistrer : node scripts/voix-textes.mjs
// À relancer si des questions changent, avant de relancer l'enregistrement.
import { writeFileSync } from "node:fs";
import { QUESTIONS } from "../src/data/questions.js";
import { clipId, toSpoken } from "../src/voiceText.js";

const end = (t) => (/[.!?…]$/.test(t) ? t : t.replace(/\s*[:;,]$/, "") + (/\s*[:;,]$/.test(t) ? " :" : "."));
const texts = [..."ABCDEF"].map((l) => `Réponse ${l}`).concat("Plusieurs réponses possibles.");
QUESTIONS.forEach((q) => texts.push(q.question, ...q.answers.map((a) => a.text)));

const seen = new Map();
for (const t of texts) {
  const id = clipId(t);
  if (seen.has(id) && seen.get(id).t !== t) throw new Error(`Même nom pour deux textes : ${t}`);
  if (!seen.has(id)) seen.set(id, { t, row: [id, end(toSpoken(t))] });
}
const rows = [...seen.values()].map((v) => v.row);
writeFileSync(new URL("../public/voix/textes.json", import.meta.url), JSON.stringify(rows));
console.log(rows.length, "textes,", rows.reduce((n, r) => n + r[1].length, 0), "caractères");
