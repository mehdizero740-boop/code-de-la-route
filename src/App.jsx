import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { THEMES, QUESTIONS, getQuestionsByTheme } from "./data/questions.js";
import { COURSES, getCourse } from "./data/courses.js";
import InstallBanner from "./InstallBanner.jsx";
import { speechSupported, isVoiceOn, setVoiceOn, speak, preloadSpeech, stopSpeaking, unlockSpeechOnFirstTap } from "./speech.js";
import {
  cloudEnabled, getSessionProfile, subscribeAuth, signUpCloud, signInCloud,
  sendPasswordReset, updatePassword,
  createLocalProfile, signOutProfile, getStats, recordAnswer, nextStat, saveSession, loadSession, clearSession, pickAdaptive, pickExam, computeMastery,
  touchStreak, getStreak, hasPracticedToday, recordReadinessSnapshot, getReadinessHistory,
  recordExamPass, hasPassedExam,


} from "./storage.js";


/* ---------- Photos réelles par thème (illustration "en situation") ---------- */
const THEME_PHOTOS = {
  signalisation: "https://images.unsplash.com/photo-1717339701000-990a1682f200?auto=format&fit=crop&w=420&q=65",
  priorites: "https://images.unsplash.com/photo-1759426016365-378fa10b219f?auto=format&fit=crop&w=420&q=65",
  vitesse: "https://images.unsplash.com/photo-1657047799158-dc11bdab5f8d?auto=format&fit=crop&w=420&q=65",
  conducteur: "https://images.unsplash.com/photo-1756664825114-03ea24c8d195?auto=format&fit=crop&w=420&q=65",
  usagers: "https://images.unsplash.com/photo-1754608263952-54fdff74637b?auto=format&fit=crop&w=420&q=65",
  secours: "https://images.unsplash.com/photo-1691435702806-17d0aa7b02e9?auto=format&fit=crop&w=420&q=65",
  mecanique: "https://images.unsplash.com/photo-1585225207578-919849288a18?auto=format&fit=crop&w=420&q=65",
  environnement: "https://images.unsplash.com/photo-1765272088009-100c96a4cd4e?auto=format&fit=crop&w=420&q=65",
  securite: "https://images.unsplash.com/photo-1783191658248-f4f96547cc25?auto=format&fit=crop&w=420&q=65",
  divers: "https://images.unsplash.com/photo-1721775776140-021982db0f88?auto=format&fit=crop&w=420&q=65",
};

/* ---------- Score de préparation à l'examen ---------- */
// « prêt », « prête », ou « prêt·e » si la personne ne l'a pas précisé.
const readyWord = (gender) => (gender === "femme" ? "prête" : gender === "homme" ? "prêt" : "prêt·e");

function computeReadiness(stats, gender) {
  const ready = readyWord(gender);
  const themeScores = THEMES.map((t) => {
    const pool = getQuestionsByTheme(t.id);
    const { attempted, mastered } = computeMastery(stats, pool);
    const coverage = Math.min(1, attempted / Math.min(pool.length, 20));
    const accuracy = attempted > 0 ? mastered / attempted : 0;
    const score = 0.4 * coverage + 0.6 * accuracy;
    return { ...t, attempted, mastered, score };
  });
  const pct = Math.round(
    (themeScores.reduce((sum, t) => sum + t.score, 0) / themeScores.length) * 100
  );
  const weakest = themeScores.reduce((min, t) => (t.score < min.score ? t : min), themeScores[0]);
  let message;
  if (pct < 40) message = "Continue à t'entraîner, tu as encore du chemin.";
  else if (pct < 70) message = "Tu progresses bien, poursuis sur ta lancée.";
  else if (pct < 90) message = `Tu es presque ${ready} pour l'examen !`;
  else message = `Tu es ${ready} pour l'examen !`;
    return { pct, message, weakest, ready };
}

/* ---------- Badges / succès ---------- */
function computeBadges({ mastery, streak, readiness, examPassed }) {
  return [
    { id: "first-step", icon: "🎯", label: "Premier pas", unlocked: mastery.attempted >= 1 },
    { id: "streak-3", icon: "🔥", label: "3 jours d'affilée", unlocked: streak >= 3 },
    { id: "streak-7", icon: "🔥", label: "7 jours d'affilée", unlocked: streak >= 7 },
    { id: "streak-30", icon: "🔥", label: "30 jours d'affilée", unlocked: streak >= 30 },
    { id: "mastered-50", icon: "🏅", label: "50 questions maîtrisées", unlocked: mastery.mastered >= 50 },
    { id: "mastered-200", icon: "🏅", label: "200 questions maîtrisées", unlocked: mastery.mastered >= 200 },
    { id: "mastered-500", icon: "🥇", label: "500 questions maîtrisées", unlocked: mastery.mastered >= 500 },
    { id: "exam-passed", icon: "✅", label: "Examen blanc réussi", unlocked: examPassed },
    { id: "ready-90", icon: "💯", label: `${readiness.ready.replace("p", "P")} à 90 %`, unlocked: readiness.pct >= 90 },
  ];
}

/* ---------- Splash ---------- */
function Splash() {

  return (
    <div className="splash">
      <div className="splash-badge"><span>🚗</span></div>
      <div className="splash-dashes" />
      <p className="splash-label">Chargement du code de la route…</p>
    </div>
  );
}

function SignBadge({ children, tone = "red", size = 44, icon = false, accent }) {
  return (
    <span
      className={"sign-badge" + (tone ? ` tone-${tone}` : "") + (icon ? " icon-badge" : "")}
      style={{ "--size": `${size}px`, "--accent": accent }}
    >
      {children}
    </span>
  );
}

function RoadProgress({ current, total }) {
  const pct = Math.round((current / total) * 100);
  return (
    <div className="road-progress">
      <div className="road-track">
        <div className="road-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="road-progress-label mono">{current}/{total}</span>
    </div>
  );
}

const EXAM_SECONDS = 20; // temps par question, comme à l'examen officiel

function authErrorMessage(err) {
  const msg = err?.message || "";
  if (/invalid login credentials/i.test(msg)) return "Email ou mot de passe incorrect.";
  if (/email not confirmed/i.test(msg)) return "Confirme d'abord ton adresse avec le lien reçu par email.";
  if (/already registered/i.test(msg)) return "Un compte existe déjà avec cet email.";
  if (/not authorized|sending .*email/i.test(msg)) return "L'email n'a pas pu être envoyé. Réessaie plus tard.";
  if (/rate limit|security purposes/i.test(msg)) return "Trop de demandes. Attends un peu avant de réessayer.";
  if (/different from the old/i.test(msg)) return "Choisis un mot de passe différent de l'ancien.";
  if (/fetch|network/i.test(msg)) return "Connexion impossible. Vérifie ton réseau et réessaie.";
  return msg || "Une erreur est survenue. Réessaie.";
}

/* ---------- Auth / profil (compte multi-appareils si Supabase est configuré) ---------- */
function AuthPanel({ onDone }) {
  const [mode, setMode] = useState("signup"); // signup | signin | forgot
  const [name, setName] = useState("");
  const [gender, setGender] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);

  const changeMode = (next) => { setMode(next); setError(""); setInfo(""); };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      if (mode === "signup") {
        const profile = await signUpCloud(email, password, name || email.split("@")[0], gender);
        if (profile) onDone(profile);
        else setInfo("Compte créé ! Ouvre le lien reçu par email pour l'activer (regarde aussi les spams).");
      } else if (mode === "forgot") {
        await sendPasswordReset(email);
        setInfo("Si un compte existe avec cet email, un lien vient d'être envoyé. Regarde aussi les spams.");
      } else {
        const profile = await signInCloud(email, password);
        onDone(profile);
      }
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="auth-form" onSubmit={submit}>
      <div className="auth-tabs">
        <button type="button" className={"auth-tab" + (mode === "signup" ? " active" : "")} onClick={() => changeMode("signup")}>Créer un compte</button>
        <button type="button" className={"auth-tab" + (mode !== "signup" ? " active" : "")} onClick={() => changeMode("signin")}>Se connecter</button>
      </div>
      {mode === "signup" && (
               <input className="profile-input" placeholder="Ton prénom" aria-label="Ton prénom" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} />
      )}
      {mode === "signup" && (
        <div className="gender-field" role="group" aria-label="Tu es (facultatif)">
          <span className="gender-label">Tu es <small>(facultatif)</small></span>
          {[["femme", "Femme"], ["homme", "Homme"]].map(([value, label]) => (
            <button key={value} type="button" className={"gender-btn" + (gender === value ? " active" : "")} aria-pressed={gender === value}
              onClick={() => setGender(gender === value ? "" : value)}>{label}</button>
          ))}
        </div>
      )}
      <input className="profile-input" type="email" placeholder="Email" aria-label="Adresse email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      {mode !== "forgot" && (
        <input className="profile-input" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} placeholder="Mot de passe (6 caractères min.)" aria-label="Mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} required />
      )}

      {error && <p className="auth-error" role="alert">{error}</p>}
      {info && <p className="auth-info" role="status">{info}</p>}
      <button type="submit" className="btn-primary profile-submit" disabled={loading} style={{ width: "100%" }}>
        {loading ? "…" : mode === "signup" ? "Créer mon compte" : mode === "forgot" ? "Recevoir le lien" : "Se connecter"}
      </button>
      {mode === "signin" && <button type="button" className="auth-link" onClick={() => changeMode("forgot")}>Mot de passe oublié ?</button>}
      {mode === "forgot" && <button type="button" className="auth-link" onClick={() => changeMode("signin")}>← Retour à la connexion</button>}
      {mode === "signup" && <p className="auth-hint">Utilise le même email + mot de passe sur un autre appareil pour retrouver ta progression.</p>}
    </form>
  );
}

/* ---------- Nouveau mot de passe (après le lien reçu par email) ---------- */
function NewPasswordScreen({ onDone }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await updatePassword(password);
      setSaved(true);
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="theme-list-screen">
      <h1 className="progress-title">Nouveau mot de passe</h1>
      {saved ? (
        <div className="auth-form">
          <p className="auth-info" role="status">C'est bon, ton mot de passe est modifié.</p>
          <button type="button" className="btn-primary" onClick={onDone}>Continuer</button>
        </div>
      ) : (
        <form className="auth-form" onSubmit={submit}>
          <input className="profile-input" type="password" autoComplete="new-password" placeholder="Nouveau mot de passe (6 caractères min.)" aria-label="Nouveau mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} required />
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button type="submit" className="btn-primary" disabled={loading}>{loading ? "…" : "Enregistrer"}</button>
        </form>
      )}
    </div>
  );
}

/* ---------- Confirmation avant de se déconnecter ---------- */
function LogoutDialog({ cloud, onCancel, onConfirm }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.showModal(); }, []);

  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-labelledby="logout-title"
      onCancel={(e) => { e.preventDefault(); onCancel(); }}
      onClick={(e) => { if (e.target === ref.current) onCancel(); }}
    >
      <div className="confirm-dialog-body">
        <h2 id="logout-title">Êtes-vous sûr de vouloir vous déconnecter ?</h2>
        <p>
          {cloud
            ? "Votre progression reste enregistrée dans votre compte. Vous la retrouverez en vous reconnectant."
            : "La progression de ce profil sera effacée de cet appareil."}
        </p>
        <div className="confirm-dialog-actions">
          <button className="btn-ghost" onClick={onCancel} autoFocus>Annuler</button>
          <button className="btn-danger" onClick={onConfirm}>Se déconnecter</button>
        </div>
      </div>
    </dialog>
  );
}

function ProfileBar({ profile, mastery, readiness, onLocalProfile, onCloudDone, onOpenProgress, onLogout }) {

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");

  if (!profile) {
    return (
      <div className="profile-bar guest">
        {!open ? (
          <button className="profile-bar-cta" onClick={() => setOpen(true)}>
            <SignBadge tone="yellow" size={30}>👤</SignBadge>
            <span>{cloudEnabled ? "Se connecter pour retrouver ta progression partout" : "Créer un profil pour suivre ta progression"}</span>
          </button>
        ) : cloudEnabled ? (
          <AuthPanel onDone={(p) => { onCloudDone(p); setOpen(false); }} />
        ) : (
          <form
            className="profile-form"
            onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onLocalProfile(name); setOpen(false); } }}
          >
                        <input className="profile-input" placeholder="Ton prénom" aria-label="Ton prénom" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={30} />

            <button type="submit" className="btn-primary profile-submit" disabled={!name.trim()}>OK</button>
            <button type="button" className="btn-ghost profile-cancel" onClick={() => setOpen(false)}>Annuler</button>
          </form>
        )}
        {!open && mastery.attempted > 0 && (
          <button className="guest-progress" onClick={onOpenProgress}>
            <span>📈 Ma progression</span>
            <span className="readiness-pill" title={readiness.message}>🎯 {readiness.pct}% {readiness.ready}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="profile-bar signed-in">
      <button className="profile-summary" onClick={onOpenProgress}>
        <SignBadge tone="green" size={34}>{profile.name.charAt(0).toUpperCase()}</SignBadge>
        <span className="profile-summary-text">
          <strong>{profile.name}</strong>
          <span className="mono">{mastery.mastered}/{mastery.attempted} maîtrisées{profile.cloud ? " · compte" : " · local"}</span>
        </span>
      </button>
            {mastery.attempted > 0 && (
        <span className="readiness-pill" title={readiness.message}>🎯 {readiness.pct}% {readiness.ready}</span>
      )}
           <button className="profile-logout" onClick={onLogout} title="Se déconnecter" aria-label="Se déconnecter">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M15 8l4 4-4 4M19 12H9" />
            </svg>
          </button>

    </div>
  );
}

function Home({ onStartExam, onOpenThemes, onOpenCourses, onStartTheme, onStartDifficulty, onStartReview, reviewCount, resume, onResume, profile, mastery, readiness, streak, practicedToday, onLocalProfile, onCloudDone, onOpenProgress, onLogout, onOpenLegal }) {


  return (
    <div className="home">
      <ProfileBar profile={profile} mastery={mastery} readiness={readiness} onLocalProfile={onLocalProfile} onCloudDone={onCloudDone} onOpenProgress={onOpenProgress} onLogout={onLogout} />

      <header className="hero">
             <div className="hero-top">
          <div>
            <span className="hero-eyebrow">Examen du permis B</span>
            <h1>Code de<br />la Route</h1>
          </div>
          <div className="hero-stat">
            <span className="hero-stat-num">{QUESTIONS.length}</span>
            <span className="hero-stat-label">Questions</span>
          </div>
        </div>
             {streak > 0 && practicedToday && (
          <div className="streak-badge">
            🔥 {streak} jour{streak > 1 ? "s" : ""} d'affilée !
          </div>
        )}
        {streak > 0 && !practicedToday && (
          <div className="streak-badge streak-reminder">
            ⏰ Ta série de {streak} jour{streak > 1 ? "s" : ""} est en jeu -- entraîne-toi aujourd'hui pour la garder !
          </div>
        )}

        <p className="hero-sub">
          Vrais panneaux, corrections détaillées, conditions d'examen réelles.
          Entraîne-toi thème par thème ou passe directement un examen blanc chronométré.
        </p>
        <div className="hero-actions">
          {resume && (
            <button className="btn-primary btn-hero" onClick={onResume}>
              Reprendre : question {resume.answers.length + 1} sur {resume.ids.length}
            </button>
          )}
          <button className={(resume ? "btn-ghost-light" : "btn-primary") + " btn-hero"} onClick={onStartExam}>
            Démarrer l'examen blanc : 40 questions, 20 s chacune
          </button>
                    <button className="btn-ghost-light btn-hero" onClick={onOpenThemes}>
            Découvrir par thème
          </button>
          {reviewCount > 0 && (
            <button className="btn-ghost-light btn-hero btn-review" onClick={onStartReview}>
              ❌ Réviser mes erreurs ({reviewCount})
            </button>
          )}
        </div>

        <div className="hero-trust">
          <span className="hero-trust-item">🔁 Entraînement illimité</span>
          <span className="hero-trust-item">🚫 0 pub</span>
          <span className="hero-trust-item">⚖️ Questions mises à jour selon le code en vigueur</span>
        </div>
      </header>


      <button className="course-banner" onClick={onOpenCourses}>
        <span className="course-banner-icon">📚</span>
        <span className="course-banner-text">
          <span className="course-banner-title">Fiches de cours</span>
          <span className="course-banner-sub">{Object.keys(COURSES).length} thèmes expliqués en détail avant de t'entraîner</span>
        </span>
        <span className="course-banner-arrow">→</span>
      </button>
      <h2 className="section-title">S'entraîner par niveau</h2>
      <div className="theme-grid">
        <button className="theme-card" onClick={() => onStartDifficulty("facile")}>
          <SignBadge tone="green" icon size={38}>🟢</SignBadge>
          <span className="theme-label">Facile</span>
          <span className="theme-count mono">{QUESTIONS.filter((q) => q.difficulty === "facile").length} questions</span>
        </button>
        <button className="theme-card" onClick={() => onStartDifficulty("moyen")}>
          <SignBadge tone="yellow" icon size={38}>🟠</SignBadge>
          <span className="theme-label">Intermédiaire</span>
          <span className="theme-count mono">{QUESTIONS.filter((q) => q.difficulty === "moyen").length} questions</span>
        </button>
        <button className="theme-card" onClick={() => onStartDifficulty("difficile")}>
          <SignBadge tone="red" icon size={38}>🔴</SignBadge>
          <span className="theme-label">Difficile</span>
          <span className="theme-count mono">{QUESTIONS.filter((q) => q.difficulty === "difficile").length} questions</span>
        </button>
      </div>

           <h2 className="section-title">En situation réelle</h2>
      <div className="situ-grid">
        {THEMES.map((t) => (
          <button
            key={t.id}
            className="situ-card"
            style={{ backgroundImage: `url(${THEME_PHOTOS[t.id]})` }}
            onClick={() => onStartTheme(t.id)}
          >
            <span className="situ-card-label">{t.label}</span>
          </button>
        ))}
           </div>
      <footer className="home-footer">
        <button className="home-footer-link" onClick={onOpenLegal}>Mentions légales</button>
      </footer>
    </div>
  );
}

/* ---------- Liste des thèmes (écran dédié) ---------- */
/* ---------- Recherche de questions ---------- */
function normalizeSearch(s) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function SearchScreen({ onHome }) {
  const [query, setQuery] = useState("");

  const results = useMemo(() => {
    const q = normalizeSearch(query.trim());
    if (q.length < 2) return [];
    return QUESTIONS.filter((item) => normalizeSearch(item.question).includes(q)).slice(0, 50);
  }, [query]);

  return (
    <div className="search-screen">
      <div className="quiz-topbar">
        <button className="btn-ghost" onClick={onHome}>← Accueil</button>
      </div>
      <h1 className="progress-title">Rechercher une question</h1>
      <input
        className="search-input"
        type="search"
        placeholder="Ex : priorité, feu rouge, ceinture..."
        aria-label="Rechercher une question"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoFocus
      />
      {query.trim().length > 0 && query.trim().length < 2 && (
        <p className="hero-sub" style={{ color: "var(--ink-soft)" }}>Continue à taper (au moins 2 lettres).</p>
      )}
      {query.trim().length >= 2 && (
        <p className="search-count">{results.length} résultat{results.length > 1 ? "s" : ""}</p>
      )}
      <div className="search-results">
        {results.map((item) => {
          const theme = THEMES.find((t) => t.id === item.theme);
          const correct = item.answers.find((a) => a.correct);
          return (
            <div className="search-result-card" key={item.id}>
              {theme && <span className="theme-label" style={{ color: theme.color }}>{theme.label}</span>}
              <p className="search-result-q">{item.question}</p>
              {correct && <p className="search-result-a">✅ {correct.text}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ThemeList({ onStartTheme, onHome }) {

  return (
    <div className="theme-list-screen">
      <div className="quiz-topbar">
        <button className="btn-ghost" onClick={onHome}>← Accueil</button>
      </div>
      <h1 className="progress-title">Choisis un thème</h1>
      <p className="hero-sub" style={{ color: "var(--ink-soft)", marginBottom: 20 }}>
        Séries de 20 questions, ciblées sur ce que tu maîtrises le moins.
      </p>
      <div className="theme-grid">
        {THEMES.map((t) => {
          const n = getQuestionsByTheme(t.id).length;
          return (
            <button key={t.id} className="theme-card" onClick={() => onStartTheme(t.id)} disabled={n === 0}>
              <SignBadge tone="blue" icon accent={t.color} size={38}>{t.icon}</SignBadge>
              <span className="theme-label">{t.label}</span>
              <span className="theme-count mono">{n} question{n > 1 ? "s" : ""}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Liste des cours (écran dédié) ---------- */
function CourseList({ onOpenCourse, onHome }) {
  return (
    <div className="theme-list-screen">
      <div className="quiz-topbar">
        <button className="btn-ghost" onClick={onHome}>← Accueil</button>
      </div>
      <h1 className="progress-title">Cours par thème</h1>
      <p className="hero-sub" style={{ color: "var(--ink-soft)", marginBottom: 20 }}>
        Les notions essentielles à connaître avant de t'entraîner. De nouvelles fiches arrivent régulièrement.
      </p>
      <div className="theme-grid">
        {THEMES.map((t) => {
          const available = !!COURSES[t.id];
          return (
            <button key={t.id} className="theme-card" onClick={() => available && onOpenCourse(t.id)} disabled={!available}>
              <SignBadge tone="blue" icon accent={t.color} size={38}>{t.icon}</SignBadge>
              <span className="theme-label">{t.label}</span>
              <span className="theme-count mono">{available ? "Fiche disponible" : "Bientôt disponible"}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Détail d'un cours ---------- */
function CourseDetail({ themeId, onHome, onBackToCourses, onStartTheme }) {
  const theme = THEMES.find((t) => t.id === themeId);
  const course = getCourse(themeId);
  if (!theme || !course) return null;
  return (
    <div className="course-screen">
      <div className="quiz-topbar">
        <button className="btn-ghost" onClick={onBackToCourses}>← Cours</button>
      </div>
      <div className="course-header">
        <SignBadge tone="blue" icon accent={theme.color} size={44}>{theme.icon}</SignBadge>
        <h1 className="progress-title" style={{ margin: 0 }}>{theme.label}</h1>
      </div>
      <p className="hero-sub" style={{ color: "var(--ink-soft)" }}>{course.intro}</p>
      <div className="course-sections">
        {course.sections.map((s, i) => (
          <div className="course-section" key={i}>
            <h2 className="course-section-title">{s.heading}</h2>
            {s.body.map((p, j) => (
              <p className="course-section-body" key={j}>{p}</p>
            ))}
          </div>
        ))}
      </div>
      <button className="btn-primary btn-hero" onClick={() => onStartTheme(themeId)}>
        S'entraîner sur ce thème
      </button>
    </div>
  );
}
/* ---------- Mentions légales ---------- */
function LegalScreen({ onHome }) {
  return (
    <div className="legal-screen">
      <div className="quiz-topbar">
        <button className="btn-ghost" onClick={onHome}>← Accueil</button>
      </div>
      <h1 className="progress-title">Mentions légales</h1>
      <div className="course-sections">
        <div className="course-section">
          <h2 className="course-section-title">Éditeur du site</h2>
          <p className="course-section-body">
            Ce site est édité à titre personnel par Sami, développeur indépendant, agissant en tant que particulier.
          </p>
          <p className="course-section-body">
            Contact : [email à compléter]
          </p>
        </div>
        <div className="course-section">
          <h2 className="course-section-title">Hébergement</h2>
          <p className="course-section-body">
            Le site est hébergé par Vercel Inc., 340 S Lemon Ave #4133, Walnut, CA 91789, États-Unis -- vercel.com
          </p>
          <p className="course-section-body">
            L'authentification et les données de compte (email, statistiques de progression) sont hébergées par Supabase Inc., utilisant une infrastructure cloud sécurisée.
          </p>
          <p className="course-section-body">
            La lecture des questions utilise une voix de synthèse générée par intelligence artificielle.
          </p>
        </div>
        <div className="course-section">
          <h2 className="course-section-title">Données personnelles</h2>
          <p className="course-section-body">
            Si vous créez un compte, votre adresse email, votre prénom et vos statistiques de progression (questions vues, réussies) sont conservés pour synchroniser votre avancement entre appareils. Vous pouvez aussi indiquer si vous êtes une femme ou un homme : c'est facultatif et sert uniquement à adapter les textes qui s'adressent à vous.
          </p>
          <p className="course-section-body">
            Aucune donnée n'est vendue, partagée avec des tiers à des fins commerciales, ni utilisée pour de la publicité. Vous pouvez demander la suppression de votre compte et de vos données à tout moment via l'adresse de contact ci-dessus.
          </p>
        </div>
        <div className="course-section">
          <h2 className="course-section-title">Cookies et stockage local</h2>
          <p className="course-section-body">
            Le site utilise le stockage local de votre navigateur (localStorage) pour mémoriser votre progression si vous n'êtes pas connecté, ainsi que vos préférences d'affichage. Aucun cookie publicitaire ou traceur tiers n'est utilisé.
          </p>
        </div>
        <div className="course-section">
          <h2 className="course-section-title">Propriété intellectuelle</h2>
          <p className="course-section-body">
            Le contenu pédagogique (questions, explications, fiches de cours) est proposé à titre d'entraînement et ne constitue pas un document officiel de l'administration. Les questions s'appuient sur le code de la route en vigueur, sans garantie d'exhaustivité.
          </p>
          <p className="course-section-body">
            Images des panneaux : Roulex 45, Mathgb et d'autres contributeurs de <a href="https://commons.wikimedia.org/wiki/Category:SVG_road_signs_in_France" target="_blank" rel="noreferrer">Wikimedia Commons</a>, sous licences <a href="https://creativecommons.org/licenses/by-sa/3.0/deed.fr" target="_blank" rel="noreferrer">CC BY-SA 3.0</a> et <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fr" target="_blank" rel="noreferrer">4.0</a> (ou domaine public), converties en PNG.
          </p>
        </div>
      </div>
    </div>
  );
}
/* ---------- Graphique d'évolution du score ---------- */
function ProgressChart({ history }) {
  if (!history || history.length < 2) return null;
  const width = 300, height = 90, pad = 8;
  const points = history
    .map((h, i) => {
      const x = pad + (i / (history.length - 1)) * (width - pad * 2);
      const y = height - pad - (h.pct / 100) * (height - pad * 2);
      return `${x},${y}`;
    })
    .join(" ");
  const first = history[0];
  const last = history[history.length - 1];
  return (
    <div className="progress-chart-card">
      <h2 className="course-section-title" style={{ marginBottom: 4 }}>Évolution du score de préparation</h2>
      <svg viewBox={`0 0 ${width} ${height}`} className="progress-chart-svg" preserveAspectRatio="none">
        <polyline points={points} fill="none" stroke="var(--violet-bright)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div className="progress-chart-labels">
        <span>{first.date.slice(5)}</span>
        <span>{last.date.slice(5)}</span>
      </div>
    </div>
  );
}

/* ---------- Progression ---------- */

function Progress({ profile, stats, readiness, badges, onHome, onLogout }) {

  const byTheme = THEMES.map((t) => {
    const pool = getQuestionsByTheme(t.id);
    return { ...t, ...computeMastery(stats, pool) };
  });
  const overall = computeMastery(stats, QUESTIONS);

  return (
    <div className="progress-screen">
      <div className="quiz-topbar">
        <button className="btn-ghost" onClick={onHome}>← Accueil</button>
      </div>
      <h1 className="progress-title">{profile ? `Progression de ${profile.name}` : "Ma progression"}</h1>
      {!profile && <p className="auth-hint" style={{ margin: "-10px 0 18px" }}>Enregistrée sur cet appareil. Crée un compte depuis l'accueil pour la retrouver partout.</p>}
{profile?.cloud && <p className="auth-hint" style={{ margin: "-10px 0 18px" }}>Synchronisée sur tous tes appareils via {profile.email}.</p>}
      <div className="readiness-card">
        <div className="score-ring readiness-ring" style={{ "--pct": readiness.pct }}>
          <div className="score-ring-inner">
            <span className="results-score-num">{readiness.pct}%</span>
          </div>
        </div>
        <div className="readiness-card-text">
          <strong>{readiness.message}</strong>
          {readiness.weakest && readiness.weakest.score < 0.8 && (
            <p>Le thème à travailler en priorité : <strong>{readiness.weakest.label}</strong>.</p>
          )}
        </div>
      </div>
      <ProgressChart history={getReadinessHistory(profile)} />
      <h2 className="section-title">Succès</h2>
      <div className="badges-grid">
        {badges.map((b) => (
          <div key={b.id} className={"badge-chip " + (b.unlocked ? "unlocked" : "locked")}>
            <span className="badge-chip-icon">{b.icon}</span>
            <span className="badge-chip-label">{b.label}</span>
          </div>
        ))}
      </div>

      <div className="progress-overview">


        <div className="score-ring small" style={{ "--pct": overall.total ? Math.round((overall.mastered / overall.total) * 100) : 0 }}>
          <div className="score-ring-inner">
            <span className="results-score-num">{overall.mastered}</span>
            <span className="results-score-total mono">/ {overall.total}</span>
          </div>
        </div>
        <p className="hero-sub" style={{ color: "var(--ink-soft)" }}>
          Questions maîtrisées (3 bonnes réponses d'affilée). {overall.attempted} questions déjà rencontrées, {overall.toReview} à revoir en priorité.
        </p>
      </div>
      <h2 className="section-title">Par thème</h2>
      <div className="progress-theme-list">
        {byTheme.map((t) => (
          <div className="progress-theme-row" key={t.id}>
            <SignBadge tone="blue" icon accent={t.color} size={32}>{t.icon}</SignBadge>
            <div className="progress-theme-info">
              <span className="theme-label">{t.label}</span>
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: `${t.total ? (t.mastered / t.total) * 100 : 0}%`, background: t.color }} />
              </div>
            </div>
            <span className="progress-theme-count mono">{t.mastered}/{t.total}</span>
          </div>
        ))}
      </div>
      {profile && <button className="btn-ghost profile-reset" onClick={onLogout}>Se déconnecter</button>}
    </div>
  );
}

function QuestionImage({ src, alt }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  return (
    <div className="question-image-wrap">
      <img src={src} alt={alt} className="question-image" onError={() => setFailed(true)} loading="lazy" />
    </div>
  );
}

const LETTERS = ["A", "B", "C", "D", "E", "F"];

function Quiz({ questions, exam = false, previousAnswers = [], onProgress, onFinish, onExit, onAnswer }) {
  // previousAnswers : réponses déjà données quand on reprend une série.
  const [index, setIndex] = useState(previousAnswers.length);
  const [selected, setSelected] = useState([]);
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState(previousAnswers.filter((a) => a.correct).length);
  const [answers, setAnswers] = useState(previousAnswers);

  const qc = questions[index];
 const shuffledAnswers = useMemo(() => {
    const arr = qc.answers.map((a) => ({ ...a }));
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }, [qc]);
  const multi = shuffledAnswers.filter((a) => a.correct).length > 1;

  // ---------- Lecture à voix haute ----------
  const [voice, setVoice] = useState(isVoiceOn);
  // Examen blanc : comme le jour J, le chrono démarre une fois la question lue.
  const [examHold, setExamHold] = useState(() => exam && isVoiceOn());
  const readQuestion = (onEnd) => speak([
    qc.question,
    multi ? "Plusieurs réponses possibles." : "",
    ...shuffledAnswers.map((a, i) => [`Réponse ${LETTERS[i]}`, a.text]),
  ], onEnd);
  const stopVoice = () => { stopSpeaking(); setExamHold(false); };
  const toggleVoice = () => {
    const on = !voice;
    setVoice(on);
    setVoiceOn(on);
    if (on) readQuestion(); else stopVoice();
  };
  useEffect(() => {
    if (!voice) return;
    if (exam) setExamHold(true);
    readQuestion(() => setExamHold(false));
    const upcoming = questions[index + 1];
    if (upcoming) preloadSpeech([upcoming.question, ...upcoming.answers.map((a) => a.text)]);
    return stopSpeaking;
    // Seul le changement de question relance la lecture.
  }, [index]);
  useEffect(() => {
    const onHide = () => { if (document.hidden) stopVoice(); };
    document.addEventListener("visibilitychange", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); stopSpeaking(); };
  }, []);

  const toggleAnswer = (i) => {
    if (revealed) return;
    if (multi) setSelected((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]));
    else setSelected([i]);
  };

  const isRight = () => {
    const correctSet = shuffledAnswers.map((a, i) => (a.correct ? i : null)).filter((x) => x !== null);
    return correctSet.length === selected.length && correctSet.every((i) => selected.includes(i));
  };

  const validate = () => {
    if (selected.length === 0) return;
    if (exam) { submitExamAnswer(); return; }
    stopSpeaking();
    const isCorrect = isRight();
    if (isCorrect) setScore((s) => s + 1);
    const nextAnswers = [...answers, { question: qc, selected, correct: isCorrect }];
    setAnswers(nextAnswers);
    onAnswer(qc.id, isCorrect);
    onProgress?.(nextAnswers);
    setRevealed(true);
  };

  // Examen blanc : on enregistre la réponse (même vide si le temps est écoulé)
  // et on passe à la suite, sans correction avant la fin.
  const submittedIndex = useRef(-1);
  const submitExamAnswer = () => {
    if (submittedIndex.current === index) return; // évite un double envoi (clic + fin du chrono)
    submittedIndex.current = index;
    const isCorrect = isRight();
    const given = selected.map((i) => shuffledAnswers[i].text);
    const nextAnswers = [...answers, { question: qc, selected, given, correct: isCorrect }];
    const nextScore = score + (isCorrect ? 1 : 0);
    onAnswer(qc.id, isCorrect);
    setAnswers(nextAnswers);
    setScore(nextScore);
    if (index + 1 >= questions.length) onFinish({ score: nextScore, total: questions.length, answers: nextAnswers, exam: true });
    else { setIndex(index + 1); setSelected([]); }
  };

  const [secondsLeft, setSecondsLeft] = useState(EXAM_SECONDS);
  const submitRef = useRef(submitExamAnswer);
  submitRef.current = submitExamAnswer;
  useEffect(() => {
    if (!exam || examHold) return;
    // Basé sur l'heure de fin : le chrono reste juste même si l'onglet passe en arrière-plan.
    const deadline = Date.now() + EXAM_SECONDS * 1000;
    setSecondsLeft(EXAM_SECONDS);
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) { clearInterval(timer); submitRef.current(); }
    }, 250);
    return () => clearInterval(timer);
  }, [exam, index, examHold]);
  useEffect(() => { if (exam) { setSecondsLeft(EXAM_SECONDS); window.scrollTo(0, 0); } }, [exam, index]);

  const next = () => {
    if (index + 1 >= questions.length) onFinish({ score, total: questions.length, answers });
    else { setIndex((i) => i + 1); setSelected([]); setRevealed(false); window.scrollTo(0, 0); }
  };

  const lastAnswer = answers[answers.length - 1];

  useEffect(() => {
    if (!revealed) return;
    let startX = null;
    let triggered = false;
    const onStart = (e) => { startX = e.touches[0].clientX; triggered = false; };
    const onMove = (e) => {
      if (startX === null || triggered) return;
      const deltaX = e.touches[0].clientX - startX;
      if (deltaX < -50) { triggered = true; next(); }
    };
    document.addEventListener("touchstart", onStart, { capture: true, passive: true });
    document.addEventListener("touchmove", onMove, { capture: true, passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart, { capture: true });
      document.removeEventListener("touchmove", onMove, { capture: true });
    };
  }, [revealed, index]);



  return (
      <div className="quiz">
      <div className="quiz-topbar">
        <button className="btn-ghost" onClick={onExit}>← Quitter</button>
        <RoadProgress current={index + 1} total={questions.length} />
        {exam && (
          <span className={"exam-timer mono" + (secondsLeft <= 5 ? " urgent" : "")} role="timer" aria-label={`${secondsLeft} secondes restantes`}>
            {secondsLeft} s
          </span>
        )}
      </div>
  <div
      className="quiz-card"
        key={index}
  >

              <span className="quiz-theme-tag">{THEMES.find((t) => t.id === qc.theme)?.label}</span>
        {!qc.image && (
          <div className="quiz-photo" style={{ backgroundImage: `url(${THEME_PHOTOS[qc.theme] || THEME_PHOTOS.divers})` }} />
        )}
        <h2 className="quiz-question">{qc.question}</h2>
        {speechSupported && (
          <div className="voice-bar">
            <button className={"voice-btn" + (voice ? " on" : "")} onClick={toggleVoice} aria-pressed={voice}>
              {voice ? "🔇 Couper la voix" : "🔊 Écouter les questions"}
            </button>
            {voice && !revealed && !examHold && (
              <button className="voice-btn" onClick={() => readQuestion()}>🔁 Réécouter</button>
            )}
          </div>
        )}
        {examHold && <p className="quiz-hint">Le chrono démarre à la fin de la lecture.</p>}
        {multi && <p className="quiz-hint">Plusieurs réponses possibles</p>}
        <QuestionImage src={qc.image} alt={qc.question} />
               <div className="answers">
          {shuffledAnswers.map((a, i) => {
            let cls = "answer";
            if (selected.includes(i)) cls += " selected";
            if (revealed) { if (a.correct) cls += " correct"; else if (selected.includes(i)) cls += " wrong"; }
            const isLastSelected = !revealed && selected.length > 0 && i === selected[selected.length - 1];
            return (
              <React.Fragment key={i}>
                <button className={cls} onClick={() => toggleAnswer(i)}>
                  <span className="answer-marker">
                    {multi ? (selected.includes(i) ? "☑" : "☐") : (selected.includes(i) ? "●" : "○")}
                  </span><span><b className="answer-letter">{LETTERS[i]}.</b> {a.text}</span>
                </button>
                {isLastSelected && !exam && (
                  <button className="btn-primary answer-validate" onClick={validate}>Valider</button>
                )}
              </React.Fragment>
            );
          })}
        </div>
        {exam && (
          <button className="btn-primary exam-validate" onClick={validate} disabled={selected.length === 0}>
            {index + 1 >= questions.length ? "Valider et terminer" : "Valider"}
          </button>
        )}
        {revealed && (
          <div className={"explanation " + (lastAnswer?.correct ? "ok" : "ko")}>
            <strong>{lastAnswer?.correct ? "Bonne réponse !" : "Pas tout à fait."}</strong>
            <p>{qc.explanation}</p>
          </div>
        )}
        {revealed && (
          <button className="swipe-hint" onClick={next}>
            <span className="swipe-hint-arrow" aria-hidden="true">👈</span>
            <span>
              {index + 1 >= questions.length ? "Glisse vers la gauche pour voir ton résultat" : "Glisse vers la gauche pour continuer"}
              <small>ou touche ici</small>
            </span>
          </button>
        )}

      </div>
    </div>
  );
}

function useCountUp(target, duration = 900) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    let raf;
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(eased * target));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}

function Confetti() {
  const pieces = Array.from({ length: 18 });
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((_, i) => (
        <span key={i} className={"confetti-piece c" + (i % 4)} style={{ left: `${(i * 97) % 100}%`, animationDelay: `${(i % 6) * 0.12}s` }} />
      ))}
    </div>
  );
}

function Results({ result, profile, onRestart, onHome, onOpenProgress }) {
  const { score, total, answers, exam } = result;
  const pct = Math.round((score / total) * 100);
  const passed = exam ? score >= 35 : pct >= 80;
  const animatedScore = useCountUp(score);

  const byTheme = THEMES.map((t) => {
    const inTheme = answers.filter((a) => a.question.theme === t.id);
    if (inTheme.length === 0) return null;
    const correct = inTheme.filter((a) => a.correct).length;
    return { ...t, correct, total: inTheme.length, pct: correct / inTheme.length };
  }).filter(Boolean);

  const weakest = byTheme.length
    ? byTheme.reduce((worst, t) => (t.pct < worst.pct ? t : worst), byTheme[0])
    : null;

  const statusMsg = exam
    ? (passed
        ? "Admis ! Tu passerais l'examen officiel (seuil : 35/40)."
        : `Pas encore. Il faut 35/40 pour valider : il te manque ${35 - score} bonne${35 - score > 1 ? "s" : ""} réponse${35 - score > 1 ? "s" : ""}.`)
    : (passed ? "Belle série, continue comme ça !" : "Continue de t'entraîner, tu progresses.");

   const focusMsg = weakest && weakest.pct < 1
    ? `Ton point faible sur cette série : ${weakest.label.toLowerCase()} (${weakest.correct}/${weakest.total}).`
    : null;

  const handleShare = () => {
    const url = "https://code-de-la-route-ten.vercel.app/";
    const text = passed
      ? `J'ai eu ${score}/${total} au code de la route sur cette appli gratuite et sans pub ! Essaie toi aussi 👉`
      : `Je m'entraîne au code de la route avec cette appli gratuite et sans pub (${score}/${total} pour l'instant) -- essaie toi aussi 👉`;
    if (navigator.share) {
      navigator.share({ title: "Code de la Route", text, url }).catch(() => {});
    } else {
      navigator.clipboard.writeText(`${text} ${url}`)
        .then(() => alert("Lien copié ! Colle-le où tu veux le partager."))
        .catch(() => {});
    }
  };


  return (
    <div className="results">
      <div className={"results-card " + (passed ? "pass" : "fail")}>
        {passed && <Confetti />}
        <div className="score-ring" style={{ "--pct": Math.round((score / total) * 100) }}>
          <div className="score-ring-inner">
            <span className="results-score-num">{animatedScore}</span>
            <span className="results-score-total mono">/ {total}</span>
          </div>
        </div>
        <p className="results-status">{statusMsg}</p>
        {focusMsg && <p className="results-focus">{focusMsg}</p>}
      </div>

      <h2 className="section-title">Détail par thème</h2>
      <div className="results-theme-list">
        {byTheme.map((t) => (
          <div className="results-theme-row" key={t.id}>
            <SignBadge tone="blue" icon accent={t.color} size={30}>{t.icon}</SignBadge>
            <div className="progress-theme-info">
              <span className="theme-label">{t.label}</span>
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: `${t.pct * 100}%`, background: t.pct === 1 ? "var(--green)" : t.color }} />
              </div>
            </div>
            <span className="progress-theme-count mono">{t.correct}/{t.total}</span>
          </div>
        ))}
      </div>

      <h2 className="section-title">Revoir les erreurs</h2>
      <div className="review-list">
        {answers.filter((a) => !a.correct).map((a, i) => (
          <div className="review-item" key={i}>
            <p className="review-q">{a.question.question}</p>
            <QuestionImage src={a.question.image} alt="" />
            {a.given && <p className="review-given">Ta réponse : {a.given.length > 0 ? a.given.join(" / ") : "aucune (temps écoulé)"}</p>}
            <p className="review-answer">Bonne réponse : {a.question.answers.filter((x) => x.correct).map((x) => x.text).join(" / ")}</p>
            <p className="review-explanation">{a.question.explanation}</p>
          </div>
        ))}
        {answers.every((a) => a.correct) && <p className="review-perfect">Aucune erreur, sans faute ! 👏</p>}
      </div>
            <div className="quiz-actions results-actions">
        <button className="btn-ghost" onClick={handleShare}>📤 Partager</button>
        <button className="btn-ghost" onClick={onHome}>Accueil</button>
        <button className="btn-ghost" onClick={onOpenProgress}>Ma progression</button>
        <button className="btn-primary" onClick={onRestart}>Recommencer</button>
      </div>

    </div>
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [screen, setScreen] = useState("home");
  const [questions, setQuestions] = useState([]);
  const [examMode, setExamMode] = useState(false);
  const [previousAnswers, setPreviousAnswers] = useState([]);
  const [result, setResult] = useState(null);
  const [profile, setProfile] = useState(null);
      const [stats, setStats] = useState({});
  const [courseThemeId, setCourseThemeId] = useState(null);
  const [streak, setStreak] = useState(0);
   const [practicedToday, setPracticedToday] = useState(true);
  const [examPassed, setExamPassed] = useState(false);

  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem("cdlr_theme") || "light"; } catch { return "light"; }
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem("cdlr_theme", theme); } catch {}
  }, [theme]);

  useEffect(() => unlockSpeechOnFirstTap(), []);

  // Chaque nouvel écran s'ouvre en haut de page.
  useEffect(() => { window.scrollTo(0, 0); }, [screen]);

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === "dark" ? "light" : "dark"));
  }, []);


  // Charge la session au démarrage + écoute les changements de connexion.
  useEffect(() => {
    let active = true;
    (async () => {
      const p = await getSessionProfile();
      if (active) setProfile(p);
    })();
    const unsubscribe = subscribeAuth(
      // Même compte : on garde l'objet actuel pour ne pas recharger les stats en plein quiz.
      (p) => { if (active) setProfile((cur) => (cur && p && cur.id === p.id ? cur : p)); },
      () => { if (active) setScreen("new-password"); }
    );
    const t = setTimeout(() => setBooting(false), 900);
    return () => { active = false; unsubscribe(); clearTimeout(t); };
  }, []);

   // Recharge les stats à chaque changement de profil (connexion / déconnexion).
  useEffect(() => {
    let active = true;
    (async () => {
      const s = await getStats(profile);
      if (active) setStats(s);
    })();
        setStreak(getStreak(profile));
        setPracticedToday(hasPracticedToday(profile));
    setExamPassed(hasPassedExam(profile));


    return () => { active = false; };
  }, [profile]);

  const statsRef = useRef(stats);
  statsRef.current = stats;

  const mastery = useMemo(() => computeMastery(stats, QUESTIONS), [stats]);
  const readiness = useMemo(() => computeReadiness(stats, profile?.gender), [stats, profile?.gender]);
  const badges = useMemo(
    () => computeBadges({ mastery, streak, readiness, examPassed }),
    [mastery, streak, readiness, examPassed]
  );


  useEffect(() => {
    if (mastery.attempted > 0) recordReadinessSnapshot(profile, readiness.pct);
  }, [profile, mastery.attempted, readiness.pct]);

  const reviewPool = useMemo(
    () => QUESTIONS.filter((q) => (stats[q.id]?.wrong || 0) > 0 && (stats[q.id]?.streak || 0) < 3),
    [stats]
  );

  const startExam = useCallback(() => {
    setQuestions(pickExam(QUESTIONS, stats));
    setPreviousAnswers([]);
    setExamMode(true);
    setScreen("quiz");
  }, [stats]);

  const startPractice = useCallback((pool) => {
    if (pool.length === 0) return;
    setQuestions(pickAdaptive(pool, Math.min(20, pool.length), stats));
    setPreviousAnswers([]);
    setExamMode(false);
    setScreen("quiz");
  }, [stats]);

  // Série interrompue : relue à chaque retour sur l'accueil ou changement de compte.
  const resumable = useMemo(() => {
    const saved = screen === "home" ? loadSession(profile) : null;
    if (!saved) return null;
    const byId = new Map(QUESTIONS.map((q) => [q.id, q]));
    const complete = saved.ids.every((id) => byId.has(id)) && saved.answers.every((a, i) => a.id === saved.ids[i]);
    return complete ? { ...saved, byId } : null;
  }, [screen, profile]);

  const resumeSession = useCallback(() => {
    if (!resumable) return;
    setQuestions(resumable.ids.map((id) => resumable.byId.get(id)));
    setPreviousAnswers(resumable.answers.map((a) => ({ question: resumable.byId.get(a.id), selected: [], correct: a.correct })));
    setExamMode(false);
    setScreen("quiz");
  }, [resumable]);

  const handleProgress = useCallback((answers) => {
    saveSession(profile, {
      ids: questions.map((q) => q.id),
      answers: answers.map((a) => ({ id: a.question.id, correct: a.correct })),
    });
  }, [profile, questions]);

  const startTheme = useCallback((themeId) => startPractice(getQuestionsByTheme(themeId)), [startPractice]);
  const startDifficulty = useCallback((level) => startPractice(QUESTIONS.filter((q) => q.difficulty === level)), [startPractice]);
  const startReview = useCallback(() => startPractice(reviewPool), [startPractice, reviewPool]);

  const handleAnswer = useCallback((questionId, correct) => {
    // statsRef est mis à jour tout de suite : deux réponses rapprochées ne s'écrasent pas.
    const current = statsRef.current;
    statsRef.current = { ...current, [questionId]: nextStat(current[questionId], correct) };
    setStats(statsRef.current);
    recordAnswer(profile, questionId, correct, current);
    setStreak(touchStreak(profile));
    setPracticedToday(true);

  }, [profile]);

  const finish = useCallback((r) => {
    setResult(r);
    setScreen("results");
    if (!r.exam) clearSession(profile);
    if (r.exam && r.score >= 35) {
      recordExamPass(profile);
      setExamPassed(true);
    }
  }, [profile]);


  const handleLocalProfile = useCallback((name) => {
    setProfile(createLocalProfile(name));
  }, []);

  const handleCloudDone = useCallback((p) => {
    setProfile(p);
  }, []);

  const [confirmLogout, setConfirmLogout] = useState(false);
  const askLogout = useCallback(() => setConfirmLogout(true), []);
  const logout = useCallback(() => {
    setConfirmLogout(false);
    signOutProfile(profile);
    setProfile(null);
    setStats({});
    setScreen("home");
  }, [profile]);

  if (booting) return <Splash />;

  return (
    <div className="app app-in">
      <button className="theme-toggle search-toggle" onClick={() => setScreen("search")} title="Rechercher une question" aria-label="Rechercher une question">
        🔍
      </button>
      <button className="theme-toggle" onClick={toggleTheme} title="Changer de thème" aria-label="Changer de thème">
        {theme === "dark" ? "☀️" : "🌙"}
      </button>
      {screen === "search" && (
        <SearchScreen onHome={() => setScreen("home")} />
      )}
      {screen === "home" && <InstallBanner />}
      {screen === "home" && (

              <Home
          onStartExam={startExam}
          onOpenThemes={() => setScreen("themes")}
          onOpenCourses={() => setScreen("courses")}
          onStartTheme={startTheme}
          onStartReview={startReview}
          reviewCount={reviewPool.length}
          resume={resumable}
          onResume={resumeSession}
          profile={profile}
          mastery={mastery}
          readiness={readiness}
          streak={streak}
          practicedToday={practicedToday}
          onLocalProfile={handleLocalProfile}
          onCloudDone={handleCloudDone}
               onOpenProgress={() => setScreen("progress")}
          onStartDifficulty={startDifficulty}
          onLogout={askLogout}
          onOpenLegal={() => setScreen("legal")}
        />
      )}
      {screen === "new-password" && (
        <NewPasswordScreen onDone={() => setScreen("home")} />
      )}
      {screen === "legal" && (

        <LegalScreen onHome={() => setScreen("home")} />
      )}
      {screen === "themes" && (

        <ThemeList onStartTheme={startTheme} onHome={() => setScreen("home")} />
      )}
      {screen === "courses" && (
        <CourseList
          onOpenCourse={(id) => { setCourseThemeId(id); setScreen("course"); }}
          onHome={() => setScreen("home")}
        />
      )}
      {screen === "course" && courseThemeId && (
        <CourseDetail
          themeId={courseThemeId}
          onHome={() => setScreen("home")}
          onBackToCourses={() => setScreen("courses")}
          onStartTheme={startTheme}
        />
      )}
      {screen === "progress" && (
            <Progress profile={profile} stats={stats} readiness={readiness} badges={badges} onHome={() => setScreen("home")} onLogout={askLogout} />


      )}
      {screen === "quiz" && (
        <Quiz questions={questions} exam={examMode} previousAnswers={previousAnswers} onProgress={handleProgress} onFinish={finish} onExit={() => setScreen("home")} onAnswer={handleAnswer} />
      )}
      {screen === "results" && (
        <Results result={result} profile={profile} onRestart={() => setScreen("home")} onHome={() => setScreen("home")} onOpenProgress={() => setScreen("progress")} />
      )}
      {confirmLogout && profile && (
        <LogoutDialog cloud={profile.cloud} onCancel={() => setConfirmLogout(false)} onConfirm={logout} />
      )}
    </div>
  );
}
