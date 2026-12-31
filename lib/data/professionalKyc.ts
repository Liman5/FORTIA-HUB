// Professional verification is account-bound, independent of activity, badge or role.
export type VerificationKind = "freelance" | "enterprise";
type Account = { kycStatus:string; accountType:string; accountStatus?:string; isActive?:boolean };
type Dossier = { applicantType:string;status:string };
export function professionalVerification(account:Account,dossiers:readonly Dossier[] = []):{status:"approuve"|"en_attente"|"rejete"|"non_soumis";kind:VerificationKind|null}{
  if(account.isActive===false||(account.accountStatus&&account.accountStatus!=="active"))return {status:"non_soumis",kind:null};
  const matching=dossiers.filter(d=>(d.applicantType==="enterprise"||d.applicantType==="freelance")&&(account.accountType!=="enterprise"||d.applicantType==="enterprise"));
  const approved=matching.find(d=>d.status==="Approuve");
  if(account.kycStatus==="approuve"&&approved)return {status:"approuve",kind:approved.applicantType as VerificationKind};
  if(matching.some(d=>d.status==="En_attente"))return {status:"en_attente",kind:null};
  return {status:account.kycStatus==="rejete"||matching[0]?.status==="Rejete"?"rejete":"non_soumis",kind:null};
}
