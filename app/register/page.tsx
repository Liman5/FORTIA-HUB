"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, Building2, Check, Eye, EyeOff, KeyRound, Lock, Mail, RefreshCw, Send, User, UserPlus } from "lucide-react";
import { validatePassword, validateEmailFormat } from "@/utils/authValidation";
import { apiRegisterUser, apiCheckEmailAvailability, apiSendOtp, apiVerifyOtp, apiGetAuthConfig, SENDER_EMAIL_OFFICIAL } from "@/services/api";
import { useAuth } from "@/lib/store/domains/contexts";
import { AuthScreen, AuthMessages, BusyIcon, CodeInfo } from "../login/AuthScreen";
import { alternateAuthPath, readAuthDestination } from "../login/authDestination";
import styles from "../login/AuthScreen.module.css";
import RegistrationOnboarding from "@/components/auth/RegistrationOnboarding";
import RegistrationPhone from "@/components/auth/RegistrationPhone";
import {normalizeRegistrationPhone} from "@/lib/data/registrationPhone";

const ACCOUNT_TYPES = [
  { value: "buyer", title: "Compte personnel", description: "Acheter, apprendre et développer mes activités", icon: User },
  { value: "enterprise", title: "Entreprise", description: "Représenter une organisation", icon: Building2 },
] as const;
type AccountType = typeof ACCOUNT_TYPES[number]["value"];

export default function RegisterPage() {
  const { loginUser } = useAuth();
  const [destination, setDestination] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [accountType, setAccountType] = useState<AccountType>("buyer");
  const [step, setStep] = useState<"form" | "otp">("form");
  const [otpInput, setOtpInput] = useState("");
  const [otpSender, setOtpSender] = useState(SENDER_EMAIL_OFFICIAL);
  const [verificationRequired, setVerificationRequired] = useState(true);
  const [busy, setBusy] = useState<"details" | "verify" | "resend" | null>(null);
  const [created, setCreated] = useState(false);
  const [legalVersion,setLegalVersion]=useState("");
  const [acceptedLegal,setAcceptedLegal]=useState(false);
  const [legalError,setLegalError]=useState(false);
  const [legalReload,setLegalReload]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/legal",{cache:"no-store",signal:controller.signal}).then(async r=>{
      if(!r.ok)throw Error();
      const bundle=await r.json();
      if(typeof bundle.version!=="string"||!bundle.version)throw Error();
      if(!controller.signal.aborted){setLegalVersion(bundle.version);setLegalError(false);}
    }).catch(()=>{if(!controller.signal.aborted){setLegalVersion("");setLegalError(true);}});
    return ()=>controller.abort();
  },[legalReload]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setDestination(readAuthDestination());
    apiGetAuthConfig()
      .then((config) => { if (active) setVerificationRequired(config.emailVerificationRequired); })
      .catch(() => { if (active) setVerificationRequired(true); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!created || accountType === "buyer") return;
    const timer = window.setTimeout(() => window.location.assign(readAuthDestination() ?? "/member"), 900);
    return () => window.clearTimeout(timer);
  }, [created,accountType]);

  const restrictions = validatePassword(password);
  const checks = [
    ["10 caractères minimum", restrictions.hasMinLength],
    ["Une majuscule", restrictions.hasUppercase],
    ["Un chiffre", restrictions.hasDigit],
    ["Un symbole", restrictions.hasSymbol],
  ] as const;

  async function submitRegistration(address: string, token?: string) {
    if(!legalVersion||!acceptedLegal){setError("Lisez les conditions avant de poursuivre.");return;}
    const result = await apiRegisterUser({ email: address, password, name: name.trim(), phone: phone.trim(), accountType, verificationToken: token, legalVersion, acceptedLegal:true });
    if (!result.success || !result.data?.user) {
      if(result.error?.includes("conditions ont été mises à jour")){setStep("form");setOtpInput("");setAcceptedLegal(false);setLegalVersion("");setLegalReload(n=>n+1);}
      setError(result.error || "L’inscription a été refusée.");
      return;
    }
    loginUser(result.data.user);
    setCreated(true);
    setSuccess("Votre compte est créé. Redirection…");
  }

  async function handleDetails(event: FormEvent) {
    event.preventDefault();
    if (busy || created) return;
    setError(null);
    setSuccess(null);
    const address = email.trim().toLowerCase();
    const format = validateEmailFormat(address);
    if(!legalVersion||!acceptedLegal){setError("Lisez et acceptez les conditions avant de poursuivre.");return;}
    if (!name.trim()) { setError("Renseignez votre nom complet."); return; }
    if (!normalizeRegistrationPhone(phone)) { setError("Saisissez un numéro de téléphone valide avec son indicatif."); return; }
    if (!format.isValid) { setError(format.errorMessage || "Cette adresse e-mail n’est pas valide."); return; }
    if (!restrictions.isValid) { setError(restrictions.errorMessage || "Le mot de passe ne remplit pas les critères."); return; }
    if (password !== confirmPassword) { setError("Les deux mots de passe ne correspondent pas."); return; }
    setEmail(address);
    setBusy("details");
    try {
      const check = await apiCheckEmailAvailability(address);
      if (!check.available) { setError(check.error || "Adresse e-mail non disponible."); return; }
      if (!verificationRequired) {
        await submitRegistration(address);
        return;
      }
      const result = await apiSendOtp(address);
      if (result.success) {
        setOtpSender(result.sender || SENDER_EMAIL_OFFICIAL);
        setStep("otp");
      } else setError(result.message || "Impossible d’envoyer le code. Réessayez.");
    } catch { setError("Impossible de continuer pour le moment. Réessayez."); }
    finally { setBusy(null); }
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault();
    if (busy || created || otpInput.length !== 6) return;
    setError(null);
    setSuccess(null);
    setBusy("verify");
    try {
      const result = await apiVerifyOtp(email, otpInput);
      if (!result.success || !result.verificationToken) setError(result.message || "Code de vérification invalide.");
      else await submitRegistration(email, result.verificationToken);
    } catch { setError("Vérification indisponible pour le moment. Réessayez."); }
    finally { setBusy(null); }
  }

  async function resendCode() {
    if (busy || created) return;
    setError(null);
    setSuccess(null);
    setBusy("resend");
    try {
      const result = await apiSendOtp(email);
      if (result.success) {
        setOtpInput("");
        setOtpSender(result.sender || SENDER_EMAIL_OFFICIAL);
        setSuccess("Un nouveau code a été envoyé.");
      } else setError(result.message || "Impossible de renvoyer le code. Réessayez.");
    } catch { setError("Impossible de renvoyer le code pour le moment."); }
    finally { setBusy(null); }
  }

  if(created&&accountType==="buyer")return <RegistrationOnboarding onFinish={verifyNow=>window.location.assign(verifyNow?"/member?verify=1":readAuthDestination()??"/member")}/>;

  return <AuthScreen title={step === "otp" ? "Confirmez votre adresse e-mail" : "Créer un compte"}
    description={step === "otp" ? "La vérification de votre adresse termine l’inscription." : "Choisissez votre profil et renseignez vos informations."}
    step={step === "otp" ? "Inscription · Vérification de l’e-mail" : verificationRequired ? "Inscription · Vos informations" : "Inscription Fortia Hub"}
    footer={<p>Déjà inscrit ? <Link href={alternateAuthPath("/login", destination)}>Se connecter</Link></p>}>
    <AuthMessages error={error} success={success} />
    {step === "form" ? <form className={styles.form} onSubmit={handleDetails} aria-busy={!!busy}>
      <fieldset className={styles.typeFieldset}>
        <legend>Type de compte</legend>
        <div className={styles.types}>{ACCOUNT_TYPES.map(({ value, title, description, icon: Icon }) =>
          <label className={styles.typeCard} key={value} data-selected={accountType === value}>
            <input type="radio" name="accountType" value={value} checked={accountType === value} onChange={() => setAccountType(value)} />
            <Icon size={19} aria-hidden="true" /><span><strong>{title}</strong><small>{description}</small></span>
          </label>
        )}</div>
        <p className={styles.hint}>{accountType==="buyer"?"Vous pourrez devenir vendeur, formateur ou freelance depuis votre compte.":"La vérification de votre entreprise se fait ensuite dans votre compte."}</p>
      </fieldset>
      <div className={styles.fieldGrid}>
        <label className={styles.field} htmlFor="register-name">Nom complet
          <span className={styles.inputWrap}><User size={18} aria-hidden="true" />
            <input id="register-name" name="name" autoComplete="name" required value={name} onChange={(event) => setName(event.target.value)} />
          </span>
        </label>
        <label className={styles.field} htmlFor="register-email">Adresse e-mail
          <span className={styles.inputWrap}><Mail size={18} aria-hidden="true" />
            <input id="register-email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required value={email} onChange={(event) => setEmail(event.target.value)} />
          </span>
        </label>
        <RegistrationPhone phone={phone} onChange={setPhone}/>
      </div>
      <div className={styles.fieldGrid}>
        <div className={styles.field}>
          <label htmlFor="register-password">Mot de passe</label>
          <div className={styles.inputWrap}><Lock size={18} aria-hidden="true" />
            <input id="register-password" name="password" type={showPassword ? "text" : "password"} autoComplete="new-password"
              required aria-describedby="fortia-password-rules" value={password} onChange={(event) => setPassword(event.target.value)} />
            <button className={styles.iconButton} type="button" aria-label={showPassword ? "Masquer les mots de passe" : "Afficher les mots de passe"}
              aria-controls="register-password register-confirm" onClick={() => setShowPassword((value) => !value)}>
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
        </div>
        <label className={styles.field} htmlFor="register-confirm">Confirmer le mot de passe
          <span className={styles.inputWrap}><Lock size={18} aria-hidden="true" />
            <input id="register-confirm" name="confirmPassword" type={showPassword ? "text" : "password"} autoComplete="new-password"
              required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
          </span>
        </label>
      </div>
      <ul id="fortia-password-rules" className={styles.rules} aria-label="Critères du mot de passe">
        {checks.map(([label, done]) => <li key={label} data-met={done}>{done && <Check aria-hidden="true" size={14} />} {label}</li>)}
      </ul>
      <div className={styles.legalConsent}>
        <label><input type="checkbox" name="acceptedLegal" required checked={acceptedLegal} disabled={!legalVersion||!!busy} onChange={e=>setAcceptedLegal(e.target.checked)}/>
          <span>J’ai lu et j’accepte les <Link href="/conditions-utilisation" target="_blank" rel="noopener noreferrer">Conditions d’utilisation</Link> et pris connaissance de la <Link href="/politique-confidentialite" target="_blank" rel="noopener noreferrer">Politique de confidentialité</Link>.</span>
        </label>
        {legalVersion&&<small>Version : {legalVersion}</small>}
        {!legalVersion&&<p role="status">{legalError?"Impossible de charger les conditions.":"Chargement des conditions…"} {legalError&&<button type="button" className={styles.linkButton} onClick={()=>{setAcceptedLegal(false);setLegalError(false);setLegalReload(n=>n+1);}}>Réessayer</button>}</p>}
      </div>
      <button className={styles.primary} type="submit" disabled={!!busy || created || !legalVersion}>
        {busy ? <BusyIcon /> : verificationRequired ? <Send size={18} aria-hidden="true" /> : <UserPlus size={18} aria-hidden="true" />}
        {busy ? "Veuillez patienter…" : verificationRequired ? "Recevoir le code de vérification" : "Créer mon compte"}
      </button>
    </form> : <form className={styles.form} onSubmit={verifyCode} aria-busy={!!busy}>
      <CodeInfo>Code envoyé à <strong>{email}</strong> depuis {otpSender}. Il expire dans 10 minutes.</CodeInfo>
      <label className={styles.field} htmlFor="register-otp">Code de vérification
        <span className={styles.inputWrap}><KeyRound size={18} aria-hidden="true" />
          <input className={styles.otp} id="register-otp" name="otp" type="text" inputMode="numeric" autoComplete="one-time-code"
            autoFocus maxLength={6} pattern="[0-9]{6}" required value={otpInput}
            onChange={(event) => setOtpInput(event.target.value.replace(/\D/g, "").slice(0, 6))} />
        </span>
      </label>
      <button className={styles.primary} type="submit" disabled={!!busy || created || otpInput.length !== 6}>
        {busy === "verify" ? <BusyIcon /> : <Check size={18} aria-hidden="true" />} {busy === "verify" ? "Vérification…" : "Valider et créer mon compte"}
      </button>
      <div className={styles.actions}>
        <button className={styles.linkButton} type="button" disabled={!!busy || created} onClick={() => { setStep("form"); setOtpInput(""); setError(null); setSuccess(null); }}>
          <ArrowLeft size={16} aria-hidden="true" /> Modifier l’adresse
        </button>
        <button className={styles.linkButton} type="button" disabled={!!busy || created} onClick={resendCode}>
          {busy === "resend" ? <BusyIcon /> : <RefreshCw size={16} aria-hidden="true" />} Renvoyer le code
        </button>
      </div>
    </form>}
  </AuthScreen>;
}
