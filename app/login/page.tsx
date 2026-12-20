"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, Eye, EyeOff, KeyRound, Lock, LogIn, Mail, RefreshCw } from "lucide-react";
import { apiLoginUser, apiVerifyTwoFactor } from "@/services/api";
import { useAuth } from "@/lib/store/domains/contexts";
import { AuthMessages, AuthScreen, BusyIcon, CodeInfo, PasswordHelp } from "./AuthScreen";
import { alternateAuthPath, readAuthDestination } from "./authDestination";
import styles from "./AuthScreen.module.css";

export default function LoginPage() {
  const { loginUser, isUserLoggedIn } = useAuth();
  const [destination, setDestination] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [needsTwoFactor, setNeedsTwoFactor] = useState(false);
  const [twoFactorToken, setTwoFactorToken] = useState("");
  const [otpInput, setOtpInput] = useState("");

  useEffect(() => { setDestination(readAuthDestination()); }, []);
  useEffect(() => {
    if (!isUserLoggedIn) return;
    setSuccess("Vous êtes connecté. Redirection…");
    // Request the destination with the fresh HTTP-only session cookie.
    const timer = window.setTimeout(() => window.location.assign(readAuthDestination() ?? "/member"), 400);
    return () => window.clearTimeout(timer);
  }, [isUserLoggedIn]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading || isUserLoggedIn) return;
    setError(null);
    setSuccess(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError("Renseignez votre adresse e-mail et votre mot de passe.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError("Cette adresse e-mail n’est pas valide.");
      return;
    }
    setLoading(true);
    try {
      const res = await apiLoginUser({ email: cleanEmail, password });
      if (!res.success || !res.data) {
        setError(res.error || "Adresse e-mail ou mot de passe incorrect.");
      } else if (res.data.needsTwoFactor) {
        setEmail(cleanEmail);
        setNeedsTwoFactor(true);
        setTwoFactorToken(res.data.twoFactorToken || "");
      } else if (res.data.user) {
        loginUser(res.data.user);
        setSuccess("Vous êtes connecté. Redirection…");
      } else setError("Réponse de connexion invalide.");
    } catch { setError("Connexion indisponible pour le moment. Réessayez."); }
    finally { setLoading(false); }
  }

  async function handleVerify(event: FormEvent) {
    event.preventDefault();
    if (loading || isUserLoggedIn) return;
    setError(null);
    setSuccess(null);
    if (!/^\d{6}$/.test(otpInput)) {
      setError("Le code doit comporter six chiffres.");
      return;
    }
    setLoading(true);
    try {
      const res = await apiVerifyTwoFactor(twoFactorToken, otpInput);
      if (!res.success || !res.data?.user) setError(res.error || "Code de sécurité invalide.");
      else {
        loginUser(res.data.user);
        setSuccess("Code validé. Redirection…");
      }
    } catch { setError("La vérification est indisponible pour le moment. Réessayez."); }
    finally { setLoading(false); }
  }

  async function resend() {
    if (loading || isUserLoggedIn) return;
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await apiLoginUser({ email: email.trim().toLowerCase(), password });
      if (res.success && res.data?.needsTwoFactor) {
        setTwoFactorToken(res.data.twoFactorToken || "");
        setOtpInput("");
        setSuccess("Un nouveau code a été envoyé.");
      } else setError(res.error || "Impossible de renvoyer le code. Réessayez.");
    } catch { setError("Impossible de renvoyer le code pour le moment."); }
    finally { setLoading(false); }
  }
  function backToLogin() {
    setNeedsTwoFactor(false);
    setTwoFactorToken("");
    setOtpInput("");
    setError(null);
    setSuccess(null);
  }

  return <AuthScreen title={needsTwoFactor ? "Vérifiez votre identité" : "Connexion"}
    description={needsTwoFactor ? "Saisissez le code de sécurité reçu par e-mail." : "Connectez-vous pour retrouver vos formations et vos achats."}
    step={needsTwoFactor ? "Sécurité · Étape 2 sur 2" : "Compte Fortia Hub"}
    footer={<p>Pas encore de compte ? <Link href={alternateAuthPath("/register", destination)}>Créer un compte</Link></p>}>
    <AuthMessages error={error} success={success} />
    {needsTwoFactor ? <form className={styles.form} onSubmit={handleVerify} aria-busy={loading}>
      <CodeInfo>Code envoyé à <strong>{email}</strong>. Vérifiez aussi vos courriers indésirables.</CodeInfo>
      <label className={styles.field} htmlFor="login-otp">Code de sécurité
        <span className={styles.inputWrap}><KeyRound aria-hidden="true" size={18} />
          <input id="login-otp" name="otp" autoFocus autoComplete="one-time-code" type="text" inputMode="numeric"
            className={styles.otp} pattern="[0-9]{6}" maxLength={6} required value={otpInput}
            onChange={(event) => setOtpInput(event.target.value.replace(/\D/g, "").slice(0, 6))} />
        </span>
      </label>
      <button className={styles.primary} type="submit" disabled={loading || isUserLoggedIn || otpInput.length !== 6}>
        {loading ? <BusyIcon /> : <KeyRound aria-hidden="true" size={18} />} {loading ? "Vérification…" : "Valider le code"}
      </button>
      <div className={styles.actions}>
        <button className={styles.linkButton} type="button" disabled={loading || isUserLoggedIn} onClick={backToLogin}><ArrowLeft size={16} aria-hidden="true" /> Modifier l’adresse</button>
        <button className={styles.linkButton} type="button" disabled={loading || isUserLoggedIn} onClick={resend}><RefreshCw size={16} aria-hidden="true" /> Renvoyer le code</button>
      </div>
    </form> : <form className={styles.form} onSubmit={handleSubmit} aria-busy={loading}>
      <label className={styles.field} htmlFor="login-email">Adresse e-mail
        <span className={styles.inputWrap}><Mail aria-hidden="true" size={18} />
          <input id="login-email" name="email" type="email" autoCapitalize="none" autoCorrect="off" autoComplete="username"
            spellCheck={false} enterKeyHint="next" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="vous@exemple.com" />
        </span>
      </label>
      <div className={styles.field}>
        <label htmlFor="login-password">Mot de passe</label>
        <div className={styles.inputWrap}><Lock aria-hidden="true" size={18} />
          <input id="login-password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password"
            required enterKeyHint="go" value={password} onChange={(event) => setPassword(event.target.value)} />
          <button className={styles.iconButton} type="button" aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
            aria-controls="login-password" onClick={() => setShowPassword((value) => !value)}>
            {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <Link href="/forgot-password" className={styles.recovery}><PasswordHelp /></Link>
      <button className={styles.primary} type="submit" disabled={loading || isUserLoggedIn}>
        {loading ? <BusyIcon /> : <LogIn size={18} aria-hidden="true" />} {loading ? "Connexion…" : "Se connecter"}
      </button>
    </form>}
  </AuthScreen>;
}
