type Motif = "courses" | "products" | "certificates" | "receipts" | "account";

export function MemberArt({ motif = "courses", className }: { motif?: Motif; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 174 126" fill="none" className={className}>
      <path d="M37 95 97 66l51 27-62 24z" fill="#5184B3" fillOpacity=".26" />
      <path d="M27 24h14m-7-7v14m104 35h12m-6-6v12" stroke="#D9A32B" strokeWidth="2" strokeLinecap="round" />
      <circle cx="120" cy="17" r="3" fill="#E6BB69" />
      <circle cx="25" cy="82" r="2.5" fill="#80A4C9" />
      {motif === "courses" ? <>
        <path d="m34 72 61-26 40 16-64 27z" fill="#75A0C8" />
        <path d="M34 72v13l37 17V89zm37 17v13l64-26V62z" fill="#1C4B77" />
        <path d="m37 78 34 15 61-25m-95 14 34 15 61-25" stroke="#D2E2F0" strokeWidth="1.5" />
        <path d="m43 54 54-23 34 14-56 24z" fill="#EEBD61" />
        <path d="M43 54v10l32 15V69zm32 15v10l56-24V45z" fill="#AD731C" />
        <path d="m51 34 45-18 39 15-44 18zm16 9v10c14 10 31 7 48-3v-10" fill="#274E76" stroke="#B4CEE4" strokeWidth="2" strokeLinejoin="round" />
        <path d="M124 35v14m0 0v6" stroke="#E7B656" strokeWidth="2" strokeLinecap="round" />
      </> : motif === "products" ? <>
        <path d="m43 50 48-22 47 21-48 23z" fill="#9FC0D8" stroke="#46759D" strokeWidth="2" strokeLinejoin="round" />
        <path d="M43 50v37l47 22V72zm47 22v37l48-23V49z" fill="#3B6B94" stroke="#46759D" strokeWidth="2" strokeLinejoin="round" />
        <path d="m61 42 47 22v26l13-6V57L74 35z" fill="#E4B65E" />
        <path d="m59 79 12 6m-12 0 7 3" stroke="#DCEAF4" strokeWidth="2" strokeLinecap="round" />
      </> : motif === "certificates" ? <>
        <path d="M47 28 105 17l30 19v63l-59 12-29-21z" fill="#335C85" />
        <path d="m48 26 57-10 30 20-61 11z" fill="#AFCDE5" />
        <path d="m75 47 60-11v62l-60 12z" fill="#E7F1F9" stroke="#6B91B4" strokeWidth="2" strokeLinejoin="round" />
        <path d="m85 59 38-7m-38 17 18-3" stroke="#7192AE" strokeWidth="2" strokeLinecap="round" />
        <path d="m107 85-1 16 7-5 5 2V84" fill="#9B6714" />
        <path d="M122 81a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" fill="#D9A32B" />
        <path d="m110 81 2 2 4-5" stroke="#FFF1C5" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </> : motif === "receipts" ? <>
        <path d="m53 32 64-12 10 10v59l-9-2-8 7-8-4-8 7-9-4-8 7-10-3-5 4-9-13z" fill="#6089AE" />
        <path d="m64 42 63-12v59l-9-2-8 7-8-4-8 7-9-4-8 7-10-3-3 3z" fill="#E7F1F9" />
        <path d="m75 53 36-6m-36 16 21-4m-21 14 31-6m-31 15 17-3" stroke="#7295B1" strokeWidth="2" strokeLinecap="round" />
        <circle cx="119" cy="74" r="11" fill="#D9A32B" />
        <path d="m115 74 3 3 5-6" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </> : <>
        <path d="m45 57 47-18 37 16-48 19z" fill="#A9C5DE" /><path d="M45 57v34l36 17V74zm36 17v34l48-20V55z" fill="#37668F" />
        <path d="m46 41 43-17 42 18-48 19z" fill="#EBB955" /><path d="m46 41-5 18 42 19V61zm37 20v17l52-22-4-14z" fill="#BA8430" />
        <path d="M105 72v26l15-6V66z" fill="#E6F0F8" /><path d="m89 82 12-5v12l-12 5z" fill="#86ADC8" />
      </>}
    </svg>
  );
}
