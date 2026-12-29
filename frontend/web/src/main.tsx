import "@fontsource-variable/archivo/wdth.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Racine } from "./Racine";
import "./styles.css";

createRoot(document.getElementById("racine")!).render(
  <StrictMode>
    <Racine />
  </StrictMode>,
);
