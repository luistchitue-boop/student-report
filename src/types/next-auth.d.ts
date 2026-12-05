import "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email: string | null;
      name?: string | null;
      image?: string | null;
      role?: string;
      studentIdentityId?: string;
    };
  }

  interface User {
    role?: string;
    studentIdentityId?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    role?: string;
    studentIdentityId?: string;
    email?: string | null;
  }
}

export {};
