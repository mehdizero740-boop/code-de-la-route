import { useEffect, useState } from "react";

const STORAGE_KEY = "cdr_install_banner_closed_at";
const DAYS_BEFORE_REMINDER = 14;

// Android/Chrome peut envoyer cet événement avant l'affichage de React :
// on le capture dès le chargement du fichier.
let savedPrompt = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    savedPrompt = e;
    window.dispatchEvent(new Event("cdr-install-ready"));
  });
}

function isInstalled() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

function wasClosedRecently() {
  try {
    const closedAt = Number(localStorage.getItem(STORAGE_KEY));
    return closedAt > 0 && Date.now() - closedAt < DAYS_BEFORE_REMINDER * 86400000;
  } catch {
    return false;
  }
}

function getPlatform() {
  const ua = navigator.userAgent;
  const ios =
    /iPhone|iPad|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  if (!ios && !android) return null;
  // Navigateurs intégrés : l'ajout à l'écran d'accueil y est impossible.
  if (/Instagram|FBAN|FBAV|TikTok|musical_ly|BytedanceWebview/i.test(ua)) {
    return ios ? "inapp-ios" : "inapp-android";
  }
  return ios ? "ios" : "android";
}

function ShareIcon() {
  return (
    <svg
      className="cdr-install__share"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 15V3M8 7l4-4 4 4" />
      <path d="M7 11H5v10h14V11h-2" />
    </svg>
  );
}

// Dessins génériques : caméra en pastille (iPhone) ou en point (Android).
function PhoneIcon({ kind }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5.5" y="2" width="13" height="20" rx={kind === "ios" ? 3.5 : 2} />
      {kind === "ios" ? <path d="M10.5 5.5h3" /> : <path d="M12 5.5h.01" />}
      <path d="M12 9.5v6M9.5 13l2.5 2.5 2.5-2.5" />
    </svg>
  );
}

function Steps({ platform }) {
  if (platform === "ios") {
    return (
      <ol>
        <li>
          Touche <ShareIcon /> <b>Partager</b> (parfois dans le menu <b>•••</b>)
        </li>
        <li>
          Choisis <b>Sur l'écran d'accueil</b>
        </li>
        <li>
          Touche <b>Ajouter</b>
        </li>
      </ol>
    );
  }
  if (platform === "android") {
    return (
      <ol>
        <li>
          Ouvre le menu <b>⋮</b> de ton navigateur
        </li>
        <li>
          Choisis <b>Ajouter à l'écran d'accueil</b>
        </li>
      </ol>
    );
  }
  return (
    <ol>
      <li>
        Ouvre le menu <b>•••</b> en haut de l'écran
      </li>
      <li>
        Choisis d'ouvrir la page dans{" "}
        <b>{platform === "inapp-ios" ? "Safari" : "Chrome"}</b> ou dans ton
        navigateur
      </li>
      <li>On t'explique la suite là-bas</li>
    </ol>
  );
}

export default function InstallBanner() {
  const [platform, setPlatform] = useState(null);
  const [visible, setVisible] = useState(false);
  const [detected, setDetected] = useState(null);
  const [installed, setInstalled] = useState(() => isInstalled());
  const [manual, setManual] = useState(false); // ouvert avec les boutons du haut
  const [canPrompt, setCanPrompt] = useState(Boolean(savedPrompt));

  useEffect(() => {
    const current = getPlatform();
    setDetected(current);

    const onReady = () => setCanPrompt(true);
    const onInstalled = () => { setInstalled(true); setVisible(false); };
    window.addEventListener("cdr-install-ready", onReady);
    window.addEventListener("appinstalled", onInstalled);
    if (savedPrompt) setCanPrompt(true);
    // Ouverture automatique, sauf si la personne a déjà ouvert l'explication elle-même.
    let timer;
    if (current && !isInstalled() && !wasClosedRecently()) {
      timer = setTimeout(() => {
        setPlatform((chosen) => chosen || current);
        setVisible(true);
      }, 1500);
    }

    return () => {
      clearTimeout(timer);
      window.removeEventListener("cdr-install-ready", onReady);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  function open(kind) {
    // Dans Instagram ou TikTok, il faut d'abord passer par le vrai navigateur.
    setPlatform(detected === `inapp-${kind}` ? detected : kind);
    setManual(true);
    setVisible(true);
  }

  function close() {
    setVisible(false);
    try {
      localStorage.setItem(STORAGE_KEY, String(Date.now()));
    } catch {
      // Stockage indisponible : la bannière reviendra à la prochaine visite.
    }
  }

  async function install() {
    const prompt = savedPrompt;
    if (!prompt) return;
    savedPrompt = null; // utilisable une seule fois
    setCanPrompt(false);
    try {
      await prompt.prompt();
      await prompt.userChoice;
      close();
    } catch {
      // En cas d'échec, les étapes manuelles s'affichent.
    }
  }

  if (installed) return null;

  const isIos = platform === "ios" || platform === "inapp-ios";

  return (
    <>
      <style>{css}</style>
      <div className="cdr-platforms" role="group" aria-label="Installer l'application">
        <button onClick={() => open("ios")} aria-label="Installer sur iPhone">
          <PhoneIcon kind="ios" /> iPhone
        </button>
        <button onClick={() => open("android")} aria-label="Installer sur Android">
          <PhoneIcon kind="android" /> Android
        </button>
      </div>
      {visible && (
        <aside className="cdr-install" aria-label="Installer l'application">
          <button className="cdr-install__close" onClick={close} aria-label="Fermer">
            ×
          </button>
          <p className="cdr-install__title">
            {manual ? `Installer sur ${isIos ? "iPhone" : "Android"}` : "Appli disponible sur iOS et Android"}
          </p>
          <p className="cdr-install__text">
            {detected
              ? "Gratuite, sans passer par l'App Store ni le Play Store."
              : "Ouvre ce site sur ton téléphone, puis :"}
          </p>
          {platform === "android" && detected === "android" && canPrompt ? (
            <button className="cdr-install__cta" onClick={install}>
              Ajouter à l'écran d'accueil
            </button>
          ) : (
            <Steps platform={platform} />
          )}
        </aside>
      )}
    </>
  );
}

const css = `
.cdr-platforms {
  position: absolute;
  top: 16px;
  left: 16px;
  display: flex;
  gap: 6px;
}
.cdr-platforms button {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 40px;
  padding: 0 12px 0 9px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--card);
  color: var(--ink);
  box-shadow: var(--shadow-sm);
  font: 700 13px Manrope, system-ui, sans-serif;
  cursor: pointer;
}
.cdr-platforms svg { width: 19px; height: 19px; color: var(--violet-bright); }
.cdr-platforms button:focus-visible { outline: 3px solid var(--violet-bright); outline-offset: 2px; }
@media (max-width: 350px) {
  .cdr-platforms button { padding: 0 10px; }
  .cdr-platforms svg { display: none; }
}
.cdr-install {
  position: fixed;
  z-index: 1000;
  left: 12px;
  right: 12px;
  bottom: calc(12px + env(safe-area-inset-bottom, 0px));
  max-width: 440px;
  margin: 0 auto;
  padding: 18px;
  box-sizing: border-box;
  border-radius: 20px;
  background: #4E2A78;
  color: #fff;
  font-family: Manrope, system-ui, sans-serif;
  font-size: 15px;
  line-height: 1.45;
  text-align: left;
  box-shadow: 0 12px 32px rgba(30, 10, 70, .35);
  animation: cdr-install-in .3s ease-out;
}
.cdr-install p { margin: 0; }
.cdr-install .cdr-install__title {
  padding-right: 40px;
  font-family: Sora, Manrope, system-ui, sans-serif;
  font-size: 16px;
  line-height: 1.3;
  font-weight: 700;
}
.cdr-install .cdr-install__text { margin-top: 4px; color: #E6DCF5; }
.cdr-install ol {
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
  counter-reset: cdr-step;
}
.cdr-install li {
  position: relative;
  margin: 8px 0 0;
  padding-left: 34px;
  min-height: 24px;
  counter-increment: cdr-step;
}
.cdr-install li::before {
  content: counter(cdr-step);
  position: absolute;
  left: 0;
  top: 0;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #F0AC3E;
  color: #4E2A78;
  font-size: 13px;
  font-weight: 800;
  line-height: 24px;
  text-align: center;
}
.cdr-install__share {
  display: inline-block;
  width: 18px;
  height: 18px;
  vertical-align: -3px;
  color: #F0AC3E;
}
.cdr-install__close {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 44px;
  height: 44px;
  border: 0;
  background: none;
  color: #E6DCF5;
  font-size: 26px;
  line-height: 1;
  cursor: pointer;
}
.cdr-install__cta {
  width: 100%;
  min-height: 48px;
  margin-top: 14px;
  border: 0;
  border-radius: 14px;
  background: #F0AC3E;
  color: #4E2A78;
  font: 700 16px Manrope, system-ui, sans-serif;
  cursor: pointer;
}
.cdr-install button:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
@keyframes cdr-install-in {
  from { transform: translateY(24px); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .cdr-install { animation: none; }
}
`;
