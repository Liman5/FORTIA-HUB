import { z } from "zod";
import { RESET_SIMULATION_CONFIRM, sandboxActions, type SandboxAction, type SandboxState } from "@/lib/data/sandboxFinance";
import { conflictError, AppError } from "@/lib/server/errors";

const MAX=1_000_000_000;
const balance=z.number().int().min(0).max(MAX);
const stateSchema=z.object({
  epoch:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  initial:balance, credited:balance, available:balance, held:balance,
  blocked:balance,payoutPending:balance,payoutPaid:balance,refunded:balance,
  updatedAt:z.string().nullable()
}).strict();
export const sandboxInput=z.object({operationId:z.string().uuid(),professionalId:z.string().uuid().optional(),action:z.enum(sandboxActions),amount:balance,reason:z.string().trim().min(4).max(500),confirmation:z.string().optional()}).strict();
export type SandboxInput=z.infer<typeof sandboxInput>;
export const initialSandboxState=():SandboxState=>({epoch:0,revision:0,initial:0,credited:0,available:0,held:0,blocked:0,payoutPending:0,payoutPaid:0,refunded:0,updatedAt:null});

export function sandboxConserved(s:SandboxState){
  return s.initial+s.credited===s.available+s.held+s.blocked+s.payoutPending+s.payoutPaid+s.refunded;
}
export function parseSandboxState(value:unknown) {
  if(value===undefined)return initialSandboxState();
  const parsed=stateSchema.safeParse(value);
  if(!parsed.success||!sandboxConserved(parsed.data))throw conflictError("Simulation incohérente : rapprochement nécessaire.");
  return parsed.data;
}
export function runSandboxAction(current:SandboxState,input:Pick<SandboxInput,"action"|"amount"|"confirmation">,at:string):SandboxState {
  const s=parseSandboxState(current);
  const {action,amount}=input;
  if (!Number.isSafeInteger(amount)||amount<0||amount>MAX)throw new AppError(400,"INVALID_SANDBOX_AMOUNT","Montant fictif FCFA invalide.");
  if(action==="reset"){
    if(input.confirmation!==RESET_SIMULATION_CONFIRM)throw new AppError(400,"SANDBOX_CONFIRM_REQUIRED","Saisissez la confirmation de réinitialisation de la simulation.");
    return parseSandboxState({...initialSandboxState(),epoch:s.epoch+1,revision:s.revision+1,initial:amount,available:amount,updatedAt:at});
  }
  if(amount===0)throw new AppError(400,"INVALID_SANDBOX_AMOUNT","Montant de simulation supérieur à zéro requis.");
  const next={...s,revision:s.revision+1,updatedAt:at};
  type Bucket="available"|"held"|"blocked"|"payoutPending"|"payoutPaid"|"refunded";
  const transfer=(from:Bucket,to:Bucket)=>{
    if(next[from]<amount)throw conflictError("Solde fictif insuffisant pour cette opération.");
    next[from]-=amount;next[to]+=amount;
  };
  const dispatch:Record<Exclude<SandboxAction,"reset">,()=>void>={
    sale:()=>{next.credited+=amount;next.held+=amount;},
    block:()=>transfer("held","blocked"),unblock:()=>transfer("blocked","held"),
    release:()=>transfer("held","available"),refundHold:()=>transfer("held","refunded"),
    refundAvailable:()=>transfer("available","refunded"),requestPayout:()=>transfer("available","payoutPending"),
    approvePayout:()=>transfer("payoutPending","payoutPaid"),rejectPayout:()=>transfer("payoutPending","available")
  };
  dispatch[action]();
  return parseSandboxState(next);
}

/** Explicit, conservative labels: an isDemo store or another provider is not proof of sandbox settlement. */
export function sandboxPaymentClass(row:{provider:string;status:string;gatewayResponse:unknown}) {
  const marker=(row.gatewayResponse&&typeof row.gatewayResponse==="object"?(row.gatewayResponse as {mode?:unknown}).mode:null);
  if(row.provider==="free")return "free";
  if(row.provider==="sandbox"&&marker==="sandbox")return row.status==="Valide"?"sandboxConfirmed":"sandboxOther";
  return "unclassified";
}
