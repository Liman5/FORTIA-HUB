"use client";

import {useId, useState, useRef, useEffect} from "react";
import {CheckCircle2, CircleAlert, Phone} from "lucide-react";
import {getCountryCallingCode, type CountryCode} from "libphonenumber-js/max";
import {DEFAULT_REGISTRATION_COUNTRY, parseRegistrationPhoneEntry, registrationCountryOptions} from "@/lib/data/registrationPhone";
import styles from "./RegistrationPhone.module.css";

const countries = registrationCountryOptions();

export function RegistrationPhone({phone,onChange}:{phone:string;onChange:(normalized:string)=>void}) {
  const uid=useId();
  const initial=parseRegistrationPhoneEntry(phone,DEFAULT_REGISTRATION_COUNTRY);
  const [country,setCountry]=useState<CountryCode>(initial.country);
  const [raw,setRaw]=useState(initial.national);
  const [touched,setTouched]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const parsed=parseRegistrationPhoneEntry(raw,country);
  const invalid=raw.trim()!==""&&!parsed.normalized;
  const showError=invalid||(touched&&!raw.trim());
  const countryName=countries.find(item=>item.country===country)?.name||country;
  const message=showError?(raw.trim()?(!parsed.possible?"Numéro incomplet ou longueur invalide.":"Numéro invalide pour "+countryName+"."):"Renseignez votre numéro de téléphone.")
    :parsed.normalized?"Format valide.":"Choisissez votre pays puis saisissez votre numéro.";

  useEffect(()=>{
    input.current?.setCustomValidity(raw.trim()&&!parsed.normalized?"Saisissez un numéro de téléphone valide.":"");
  },[raw,parsed.normalized]);

  function changeRaw(next:string) {
    const entry=parseRegistrationPhoneEntry(next,country);
    if(entry.isInternational&&entry.normalized){
      setCountry(entry.country);
      setRaw(entry.national);
    }else setRaw(next);
    onChange(entry.normalized||"");
  }
  function changeCountry(next:CountryCode) {
    setCountry(next);
    // Changing the country never silently reinterprets an explicitly pasted international number.
    const nextRaw=raw.trim().startsWith("+")||raw.trim().startsWith("00")?"":raw;
    setRaw(nextRaw);
    const entry=parseRegistrationPhoneEntry(nextRaw,next);
    onChange(entry.normalized||"");
  }
  return <div className={styles.field}>
    <label htmlFor={uid+"-phone"} className={styles.label}>Téléphone <span aria-hidden="true">*</span></label>
    <div className={styles.row}>
      <div className={styles.countryControl}>
        <label className={styles.visuallyHidden} htmlFor={uid+"-country"}>Pays et indicatif téléphonique</label>
        <select id={uid+"-country"} value={country} onChange={event=>changeCountry(event.target.value as CountryCode)} className={styles.countrySelect}>
          {countries.map(item=><option key={item.country} value={item.country}>{item.name} ({item.code})</option>)}
        </select>
      </div>
      <div className={styles.numberControl} data-invalid={showError}>
        <Phone size={17} aria-hidden="true"/>
        {!parsed.isInternational&&<span aria-hidden="true" className={styles.prefix}>+{getCountryCallingCode(country)}</span>}
        <input ref={input} id={uid+"-phone"} name="phone-national" type="tel" autoComplete="tel-national" inputMode="tel" required maxLength={40}
          value={raw} onChange={event=>changeRaw(event.target.value)} onBlur={()=>setTouched(true)}
          aria-invalid={showError} aria-describedby={uid+"-help"} placeholder="Votre numéro"/>
      </div>
    </div>
    <p id={uid+"-help"} role="status" aria-live="polite" className={styles.help} data-state={showError?"error":parsed.normalized?"valid":"neutral"}>
      {showError?<CircleAlert size={14} aria-hidden="true"/>:parsed.normalized?<CheckCircle2 size={14} aria-hidden="true"/>:null}
      <span>{message}</span>
    </p>
  </div>;
}

export default RegistrationPhone;
