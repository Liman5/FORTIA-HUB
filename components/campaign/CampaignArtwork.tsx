import type { EventName } from "./campaignPresentation";
import styles from "./SeasonalCampaign.module.css";

export function CampaignArtwork({ event, imageUrl, priority = false }: { event: EventName; imageUrl: string; priority?: boolean }) {
  return (
    <div className={styles.artwork} data-campaign-theme={event} aria-hidden="true">
      <svg className={styles.artworkVector} viewBox="0 0 420 440" fill="none">
        <path d="M0 380C86 302 151 390 231 337C307 287 360 286 420 329V440H0Z" fill="currentColor" opacity=".16"/>
        <circle cx="315" cy="100" r="77" fill="currentColor" opacity=".1"/>
        <circle cx="315" cy="100" r="96" stroke="currentColor" opacity=".24"/>
        <path d="M0 96C104 135 136 56 206 50M311 376C360 349 386 355 420 360" stroke="currentColor" opacity=".22"/>
        <path d="m77 116 4 10 10 4-10 4-4 10-4-10-10-4 10-4zm273 126 4 12 12 4-12 4-4 12-4-12-12-4 12-4z" fill="currentColor"/>
        {event === "noel" && <>
          <path d="m220 101 9 23 25 1-19 16 6 24-21-13-21 13 6-24-19-16 25-1z" fill="#f8d57e"/>
          <path d="M220 156c-22 48-46 76-72 100h45c-24 34-47 56-77 81h206c-29-26-55-49-78-81h46c-31-25-51-54-70-100Z" fill="#3ba086" stroke="#a1e4ce" strokeWidth="3" strokeLinejoin="round"/>
          <path d="M198 303c23 4 52-5 71-17m-82-44c24 3 48-4 57-13" stroke="#ffe4a4" strokeWidth="4" strokeLinecap="round"/>
          <circle cx="222" cy="255" r="6" fill="#f3be67"/><circle cx="181" cy="287" r="5" fill="#f2ad85"/><circle cx="257" cy="312" r="6" fill="#f3be67"/>
        </>}
        {event === "halloween" && <>
          <path d="M220 211c-6-18 2-37 19-46" stroke="#f3d88f" strokeWidth="9" strokeLinecap="round"/>
          <path d="M134 271c0-39 32-64 71-51 11-8 31-8 42 0 39-13 71 12 71 51 0 45-40 76-91 76s-93-31-93-76Z" fill="#edac65" stroke="#ffcf8a" strokeWidth="3"/>
          <path d="M190 282c9 12 20 18 34 18s26-6 35-18m-61-26h1m50 0h1" stroke="#6c3b39" strokeWidth="8" strokeLinecap="round"/>
        </>}
        {event === "1er-mai" && <>
          <path d="M216 342c0-66 19-119 58-165M221 303c-24-36-49-56-74-60M223 305c23-13 45-13 67-5" stroke="#a4c998" strokeWidth="8" strokeLinecap="round"/>
          <path d="M254 186c0-14 11-25 25-25 19 0 29 16 29 25m-70 37c0-13 10-22 22-22 17 0 24 13 24 22m-103 27c0-13-9-23-22-23-16 0-23 13-23 23" stroke="#f7e3ad" strokeWidth="11" strokeLinecap="round"/>
        </>}
        {event === "off" && <path d="m139 207 85-49 87 49-87 48zm21 30v54l64 37 64-37v-54" stroke="#f7d587" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/>}
        <path d="M112 365c0-12 10-22 22-22h143v43H134c-12 0-22-10-22-21Z" fill="#f5ca76"/>
        <path d="M271 352H136a13 13 0 0 0 0 26h135" stroke="#fff2cd" strokeWidth="7" strokeLinecap="round"/>
        <path d="M161 395c0-6 5-11 11-11h137v24H172c-6 0-11-5-11-13Z" fill="#b7dbec"/>
        <path d="M303 392H172m131 8H172" stroke="#e6f1fc" strokeWidth="3" strokeLinecap="round"/>
      </svg>
      {imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" loading={priority ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer" />
      )}
    </div>
  );
}
