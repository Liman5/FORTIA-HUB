import { AppShell } from "@/components/layout/AppShell";
import InstructorProtectionPage from "@/components/learning/protection/InstructorProtection";
export const metadata = { title: "Formations accompagnées | Fortia Hub" };
export default async function Page({ searchParams }: { searchParams: Promise<{ courseId?: string }> }) {
  const { courseId } = await searchParams;
  return <AppShell><InstructorProtectionPage courseId={typeof courseId === "string" ? courseId : undefined}/></AppShell>;
}
