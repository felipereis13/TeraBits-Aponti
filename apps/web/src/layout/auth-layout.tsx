import { Navigate, Outlet } from "react-router";
import { useSession } from "../session";
import { Brand } from "./brand";

export function AuthLayout() {
  const { token } = useSession();
  if (token) return <Navigate to="/dashboard" replace />;

  return (
    <main className="grid min-h-dvh place-items-center px-5 py-10">
      <div className="w-full max-w-md">
        <div className="mb-7"><Brand /></div>
        <div className="rounded-2xl border border-forest-800 bg-forest-900 p-6 shadow-xl shadow-black/15 sm:p-9">
          <Outlet />
        </div>
      </div>
    </main>
  );
}
