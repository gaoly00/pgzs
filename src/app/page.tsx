import { redirect } from "next/navigation";
import { verifySession } from "@/lib/auth/session";

export default async function Home() {
  const session = await verifySession();

  if (session) {
    // 已登录 → 工作台
    redirect("/projects");
  }

  // 未登录 → 官方登录页
  redirect("/login");
}
