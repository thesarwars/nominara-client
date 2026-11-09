/** DEMO ONLY. Route modules for the project sections, tools, settings and portal. */
import type { Route } from "./http";
import { attributionRoutes } from "./routes/attribution";
import { auxRoutes } from "./routes/aux";
import { categoryRoutes } from "./routes/categories";
import { commandRoutes } from "./routes/command";
import { competitorRoutes } from "./routes/competitors";
import { engineRoutes } from "./routes/engines";
import { geoRoutes } from "./routes/geo";
import { notificationRoutes } from "./routes/notifications";
import { planRoutes } from "./routes/plan";
import { portalRoutes } from "./routes/portal";
import { publicPlanRoutes } from "./routes/public-plans";
import { promptRoutes } from "./routes/prompts";
import { settingsRoutes } from "./routes/settings";
import { reportRoutes } from "./routes/reports";
import { sourceRoutes } from "./routes/sources";
import { toolRoutes } from "./routes/tools";
import { workspaceRoutes } from "./routes/workspace";

export const sectionRoutes: Route[] = [...promptRoutes, ...planRoutes, ...competitorRoutes, ...sourceRoutes, ...geoRoutes, ...auxRoutes, ...workspaceRoutes, ...attributionRoutes, ...reportRoutes, ...toolRoutes, ...settingsRoutes, ...notificationRoutes, ...portalRoutes, ...engineRoutes, ...commandRoutes, ...publicPlanRoutes, ...categoryRoutes];
