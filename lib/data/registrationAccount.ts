export type RegistrationAccountType="buyer"|"enterprise";
/** Old client requests for a freelance account create only an ordinary personal account. */
export function registrationAccountType(value:unknown):RegistrationAccountType {
  return value==="enterprise"?"enterprise":"buyer";
}
/** Legacy freelance accounts are personal accounts with an existing activity. No roles are mutated. */
export function accountKindLabel(value:unknown):string {
  return value==="enterprise"?"Entreprise":value==="admin"||value==="superadmin"||value==="super_admin"?"Administration":"Personnel";
}
