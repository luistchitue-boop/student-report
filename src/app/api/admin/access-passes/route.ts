import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { generateAccessPassesPdf } from "@/lib/access-passes-pdf";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autenticado." }, { status: 401 });
  const context = await getSchoolContext(session.user.id);
  if (!context || context.role !== "ADMIN") return Response.json({ error: "Apenas administradores podem gerar credenciais." }, { status: 403 });
  try {
    const body = await request.json();
    if ((body?.type !== "CONVIDADO" && body?.type !== "ENCARREGADO") || !Number.isInteger(body.quantity) || body.quantity < 1 || body.quantity > 40) {
      return Response.json({ error: "Selecione um tipo de credencial e uma quantidade entre 1 e 40." }, { status: 400 });
    }
    const pdf = await generateAccessPassesPdf(context.school, body.type, body.quantity);
    return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="credenciais-de-acesso.pdf"', "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    console.error("Access passes PDF error:", error);
    return Response.json({ error: "Não foi possível gerar as credenciais." }, { status: 500 });
  }
}