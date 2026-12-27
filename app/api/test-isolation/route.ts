import { NextRequest } from 'next/server';
import {assertIsolatedTestEnvironment,isLocalTestOrigin} from '@/scripts/guard-test-environment.mjs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest){
  try{assertIsolatedTestEnvironment({http:false});if(!isLocalTestOrigin(req.nextUrl.origin))throw Error('not local');return Response.json({isolated:true},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Introuvable'},{status:404,headers:{'Cache-Control':'no-store'}})}
}
