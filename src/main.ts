import "./style.css";
import "./motion.css";
import { initAnalytics } from "./ui/analytics.ts";
import { mountApp } from "./ui/app.ts";

initAnalytics();

mountApp(document.querySelector<HTMLDivElement>("#app")!);
