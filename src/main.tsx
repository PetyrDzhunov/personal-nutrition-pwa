import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { initializeDatabase } from "./db/client";
import "./index.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element #root was not found.");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

void initializeDatabase()
  .then(() => {
    document.documentElement.dataset.databaseStatus = "ready";
  })
  .catch((error: unknown) => {
    document.documentElement.dataset.databaseStatus = "error";
    document.documentElement.dataset.databaseError =
      error instanceof Error ? error.message : String(error);
  });
