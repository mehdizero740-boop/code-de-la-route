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
  const [canPrompt, setCanPrompt] = useState(Boolean(savedPrompt));

  useEffect(() => {
    const detected = getPlatform();
    if (!detected || isInstalled() || wasClosedRecently()) return;

    setPlatform(detected);
    const onReady = () => setCanPrompt(true);
    const onInstalled = () => setVisible(false);
    window.addEventListener("cdr-install-ready", onReady);
    window.addEventListener("appinstalled", onInstalled);
    if (savedPrompt) setCanPrompt(true);
    const timer = setTimeout(() => setVisible(true), 1500);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("cdr-install-ready", onReady);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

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

  if (!visible) return null;

  return (
    <aside className="cdr-install" aria-label="Installer l'application">
      <style>{css}</style>
      <button className="cdr-install__close" onClick={close} aria-label="Fermer">
        ×
      </button>
      <p className="cdr-install__title">Appli disponible sur iOS et Android</p>
      <p className="cdr-install__text">
        Gratuite, sans passer par l'App Store ni le Play Store.
      </p>
      {platform === "android" && canPrompt ? (
        <button className="cdr-install__cta" onClick={install}>
          Ajouter à l'écran d'accueil
        </button>
      ) : (
        <Steps platform={platform} />
      )}
    </aside>
  );
}

const css = `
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
