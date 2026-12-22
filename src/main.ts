import "./style.css";
import { inject } from "@vercel/analytics";
import { mountApp } from "./ui/app.ts";

if (import.meta.env.PROD && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
  inject();
}

mountApp(document.querySelector<HTMLDivElement>("#app")!);
