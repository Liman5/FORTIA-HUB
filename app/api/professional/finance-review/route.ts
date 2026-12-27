import { requireAdmin, isSuperAdminRole } from '@/lib/server/requireAdmin';
import { withApiRoute, unauthorizedError, forbiddenError } from '@/lib/server/errors';
import { enforceRateLimit } from '@/lib/server/rateLimits';
import { readFinanceReview } from '@/lib/modules/professional/financeReview';
export const dynamic='force-dynamic';
export const GET=withApiRoute(async req=>{
 const admin=await requireAdmin(req);
 if(!admin)throw unauthorizedError('Accès réservé à l’administration.');
 if(!isSuperAdminRole(admin.role))throw forbiddenError('Accès réservé à la direction.');
 await enforceRateLimit('academyProgress',req,admin.id);
 return Response.json({success:true,data:await readFinanceReview()},{headers:{'Cache-Control':'private,no-store'}});
});
