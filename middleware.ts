import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    // api/whatsapp/kapso va directo: trae su propia firma y tiene que contestar rápido
    "/((?!_next/static|_next/image|favicon.ico|api/whatsapp/kapso|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
