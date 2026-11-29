import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { AuthLayout } from "./layout/auth-layout";
import { ProtectedLayout } from "./layout/protected-layout";
import { CredentialsPage } from "./pages/credentials-page";
import { SessionProvider } from "./session";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <Routes>
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<CredentialsPage key="login" mode="login" />} />
            <Route path="/register" element={<CredentialsPage key="register" mode="register" />} />
          </Route>
          <Route element={<ProtectedLayout />}>
            <Route path="/dashboard" element={<h1 className="text-3xl font-semibold tracking-tight">Dashboard</h1>} />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
