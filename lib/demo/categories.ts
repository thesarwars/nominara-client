/** DEMO ONLY. A small stand-in for nominara-api's business_categories taxonomy (contracts/projects/business-categories.schema.ts): the real list has about 180 entries. */
import type { BusinessCategory } from "@/lib/api/contract";

const group = (parent_slug: string, parent_name: string, rows: [string, string, string][]): BusinessCategory[] =>
  rows.map(([slug, name, description]) => ({ slug, name, parent_slug, parent_name, description }));

export const DEMO_CATEGORIES: BusinessCategory[] = [
  ...group("software", "Software", [
    ["crm", "CRM software", "Tools for managing customer relationships and sales pipelines."],
    ["help_desk", "Help desk software", "Ticketing and support tools for customer service teams."],
    ["analytics", "Analytics software", "Product, web and business analytics platforms."],
    ["b2b_software", "B2B software, other", "Business software that fits no narrower category."],
  ]),
  ...group("finance", "Finance", [
    ["payments", "Payment processing", "Online payment gateways and processors."],
    ["accounting", "Accounting software", "Bookkeeping, invoicing and tax tools."],
  ]),
  ...group("commerce", "Commerce", [
    ["ecommerce_platform", "Ecommerce platforms", "Hosted platforms for building an online store."],
    ["marketplaces", "Online marketplaces", "Sites where many sellers list to many buyers."],
  ]),
  ...group("services", "Professional services", [
    ["marketing_agency", "Marketing agencies", "Agencies that run marketing for other companies."],
    ["legal_services", "Legal services", "Law firms and legal advice."],
  ]),
  { slug: "other", name: "Something else", parent_slug: null, parent_name: null, description: "A business that fits none of the groups above." },
];

export const categoryName = (slug: string | null): string | null => DEMO_CATEGORIES.find((c) => c.slug === slug)?.name ?? null;
