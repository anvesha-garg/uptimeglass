import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/background.css";
import "./styles/pages.css";
import "./styles/app.css";
import "./styles/detail.css";
import "./styles/incidents.css";
import "./styles/alerts.css";
import "./styles/live.css";
import "./styles/status.css";
import "./styles/ai.css";
import "./styles/help.css";
import "./components/glass/glass.css";
import "./components/layout/layout.css";

const root = document.getElementById("root");
if (!root) throw new Error("The #root element is missing from index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
