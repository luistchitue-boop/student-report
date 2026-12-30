import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";

export const runtime = "nodejs";

declare global { var studentAiConversationPrisma: PrismaClient | undefined; }
const prisma = globalThis.studentAiConversationPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.studentAiConversationPrisma = prisma;

export async function POST() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "STUDENT" || !session.user.studentIdentityId) {
    return Response.json({ error: "Inicie sessão com uma conta de aluno." }, { status: 401 });
  }

  const identity = await prisma.studentIdentity.findFirst({
    where: {
      id: session.user.studentIdentityId,
      active: true,
      activatedAt: { not: null },
      school: { isActive: true },
      students: { some: { active: true, turma: { academicYear: DEFAULT_ACADEMIC_YEAR } } },
    },
    select: { id: true },
  });
  if (!identity) return Response.json({ error: "A conta de aluno não está ativa ou não tem uma matrícula escolar activa." }, { status: 403 });

  const apiKey = process.env.TAVUS_API_KEY?.trim() || process.env.TAVUS?.trim();
  const palId = process.env.TAVUS_PAL_ID?.trim();
  const faceId = process.env.TAVUS_FACE_ID?.trim();
  if (!apiKey || (!palId && !faceId)) {
    return Response.json({ error: "A videochamada com IA ainda não está configurada. Contacte a administração da plataforma." }, { status: 503 });
  }

  try {
    const response = await fetch("https://tavusapi.com/v2/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey },
      body: JSON.stringify({
        ...(palId ? { pal_id: palId } : { face_id: faceId }),
        conversation_name: "Apoio ao estudo — aluno",
        conversational_context: "Conversa com um estudante numa sessão de apoio ao estudo. Fala em português claro e acolhedor. Ajuda a compreender conceitos escolares através de perguntas e explicações; não inventes factos, não solicites dados pessoais e recomenda que o estudante confirme assuntos importantes com o professor.",
        custom_greeting: "Olá! Em que matéria ou tema gostarias de receber ajuda hoje?",
        languages: ["pt"],
        require_auth: true,
        max_participants: 2,
        properties: {
          max_call_duration: 900,
          participant_left_timeout: 30,
          participant_absent_timeout: 120,
          enable_recording: false,
          enable_closed_captions: true,
        },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      console.error("Tavus conversation creation failed with status", response.status);
      return Response.json({ error: "Não foi possível iniciar a sessão de vídeo agora. Tente novamente mais tarde." }, { status: 502 });
    }

    const result = await response.json() as { conversation_id?: unknown; conversation_url?: unknown; meeting_token?: unknown };
    if (typeof result.conversation_url !== "string") {
      console.error("Tavus response did not contain a conversation URL");
      return Response.json({ error: "O serviço de vídeo não devolveu uma sala válida." }, { status: 502 });
    }
    let conversationUrl: URL;
    try { conversationUrl = new URL(result.conversation_url); }
    catch { return Response.json({ error: "O serviço de vídeo devolveu um endereço inválido." }, { status: 502 }); }
    if (conversationUrl.protocol !== "https:" || conversationUrl.hostname !== "tavus.daily.co") {
      return Response.json({ error: "O serviço de vídeo devolveu um endereço inválido." }, { status: 502 });
    }

    return Response.json({
      conversationId: typeof result.conversation_id === "string" ? result.conversation_id : null,
      conversationUrl: conversationUrl.toString(),
      meetingToken: typeof result.meeting_token === "string" ? result.meeting_token : null,
    }, {
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch (error) {
    console.error("Tavus conversation request failed", error instanceof Error ? error.name : "unknown error");
    return Response.json({ error: "Não foi possível contactar o serviço de vídeo. Tente novamente mais tarde." }, { status: 502 });
  }
}