export const mobileMoneyProviders = ["Mixx by Yas (TMoney)", "Flooz", "Wave", "Orange Money", "MTN MoMo", "Airtel Money"] as const;
export const configuredPayoutMethod = "mobile_money_confirmed";
export type MobileMoneyProvider = typeof mobileMoneyProviders[number];
export type WalletDestination = {provider: MobileMoneyProvider; lastFour: string; revision:string};

export function normalizeMobileMoneyNumber(value:unknown):string|null {
  if(typeof value!=="string" || value.length>40)return null;
  const phone=value.trim().replace(/[ .()-]/g,"");
  return /^\+[1-9]\d{7,14}$/.test(phone)?phone:null;
}
export function isMobileMoneyProvider(value:unknown):value is MobileMoneyProvider {
  return typeof value==="string" && mobileMoneyProviders.includes(value as MobileMoneyProvider);
}
export function walletDestination(info:{method:string;accountNumber:string;providerName:string;updatedAt:Date}|null|undefined):WalletDestination|null {
  if(!info || info.method!==configuredPayoutMethod || !isMobileMoneyProvider(info.providerName))return null;
  const number=normalizeMobileMoneyNumber(info.accountNumber);
  if(!number)return null;
  return {provider:info.providerName,lastFour:number.slice(-4),revision:info.updatedAt.toISOString()};
}
