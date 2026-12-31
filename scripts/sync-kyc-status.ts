// Historical script is now a read-only audit. Never infer verified state from
// email, a badge, a public profile, or an unbound historical dossier.
import dotenv from "dotenv";
import { professionalVerification } from "@/lib/data/professionalKyc";
dotenv.config({path:".env.local",quiet:true});
const {prisma}=await import("@/lib/prisma");
try{
  const accounts=await prisma.user.findMany({select:{kycStatus:true,accountType:true,isActive:true,accountStatus:true,kycSubmissions:{select:{applicantType:true,status:true},orderBy:{submittedAt:"desc"}}}});
  const mismatches=accounts.filter(a=>a.kycStatus!==professionalVerification(a,a.kycSubmissions).status).length;
  const unbound=await prisma.kycSubmission.count({where:{applicantId:null,status:"Approuve"}});
  console.log({accounts:accounts.length,mismatches,unboundApprovedDossiers:unbound,recordsChanged:0});
} finally {await prisma.$disconnect();}
