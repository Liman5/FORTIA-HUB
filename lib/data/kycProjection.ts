// Prevent protected KYC data and lock hashes from being sent without unlock.
const fields: Record<string,string[]> = {
 identity:["applicantName","firstName","lastName","repRole"],
 contact:["email","phone","country","address"],
 document:["documentType","documentNumber","idExpirationDate"],
 company:["companyName","legalForm","rccmNumber"],
 files:["idRectoUrl","idVersoUrl","selfieUrl","companyDocUrl","documentFileUrl"],
};
export function projectKycSubmission<T extends {lockCodeHash?: string; hiddenFields?: string}>(sub:T, unlocked=false) {
 const {lockCodeHash,...rest}=sub;
 const projected={...rest,isLocked:!!lockCodeHash} as Record<string,unknown>;
 if(!unlocked) for(const group of String(sub.hiddenFields||"").split(",")) for(const key of fields[group]||[]) projected[key]="";
 return projected;
}
