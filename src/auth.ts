import NextAuth from "next-auth"
import { PrismaClient } from "@prisma/client"
import Credentials from "next-auth/providers/credentials"
import bcrypt from "bcryptjs"
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years"

declare global {
  var prismaAuthClient: PrismaClient | undefined;
}

const prisma = globalThis.prismaAuthClient ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.prismaAuthClient = prisma;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
  trustHost: true,
  session: {
    strategy: "jwt",
  },
  providers: [
    Credentials({
      name: "E-mail e palavra-passe",
      credentials: {
        email: { label: "Email ou nome de utilizador", type: "text", placeholder: "nome de utilizador ou email" },
        password: { label: "Palavra-passe", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          throw new Error("O e-mail e a palavra-passe são obrigatórios")
        }

        const email = String(credentials.email).trim().toLowerCase()

        const user = await prisma.user.findUnique({ where: { email } })
        if (user?.password && await bcrypt.compare(String(credentials.password), user.password)) {
          return { id: user.id, email: user.email, name: user.name, image: user.image }
        }

        const studentIdentity = await prisma.studentIdentity.findFirst({
          where: {
            username: email,
            active: true,
            activatedAt: { not: null },
            passwordHash: { not: null },
            school: { isActive: true },
            students: { some: { active: true, turma: { academicYear: DEFAULT_ACADEMIC_YEAR } } },
          },
          select: { id: true, name: true, passwordHash: true, active: true, activatedAt: true },
        })
        if (!studentIdentity?.active || !studentIdentity.activatedAt || !studentIdentity.passwordHash) return null
        if (!await bcrypt.compare(String(credentials.password), studentIdentity.passwordHash)) return null
        return { id: studentIdentity.id, email: null, name: studentIdentity.name, role: "STUDENT", studentIdentityId: studentIdentity.id }
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id
        token.email = user.email
        token.name = user.name
        token.role = user.role
        token.studentIdentityId = user.studentIdentityId
      }

      if (token.role === "STUDENT") return token

      if (token.id) {
        const teacher = await prisma.teacher.findUnique({
          where: { userId: token.id as string },
          select: { role: true },
        })

        token.role = teacher?.role ?? "USER"
      }

      return token
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string
        session.user.email = (token.email as string | undefined) ?? session.user.email
        session.user.name = (token.name as string | undefined) ?? session.user.name
        session.user.role = (token.role as string | undefined) ?? "USER"
        session.user.studentIdentityId = token.studentIdentityId as string | undefined
      }
      return session
    },
  },
  pages: {
    signIn: "/auth/signin",
  },
})

