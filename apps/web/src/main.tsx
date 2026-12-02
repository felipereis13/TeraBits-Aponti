import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { AuthLayout } from "./layout/auth-layout";
import { ProtectedLayout } from "./layout/protected-layout";
import { CredentialsPage } from "./pages/credentials-page";
import { GithubCallbackPage } from "./pages/github-callback-page";
import { GithubPage } from "./pages/github-page";
import { NewProjectPage, ProjectDetailsPage } from "./pages/project-details-page";
import { ProjectsPage } from "./pages/projects-page";
import { SessionProvider } from "./session";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <Routes>
          <Route path="/github/callback" element={<GithubCallbackPage />} />
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<CredentialsPage key="login" mode="login" />} />
            <Route path="/register" element={<CredentialsPage key="register" mode="register" />} />
          </Route>
          <Route element={<ProtectedLayout />}>
            <Route path="/dashboard" element={<ProjectsPage />} />
            <Route path="/dashboard/github" element={<GithubPage />} />
            <Route path="/projects/new" element={<NewProjectPage />} />
            <Route path="/projects/:projectId" element={<ProjectDetailsPage />} />
            <Route path="/projects/:projectId/edit" element={<ProjectDetailsPage edit />} />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
