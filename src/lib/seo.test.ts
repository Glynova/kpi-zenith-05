import test from "node:test";
import assert from "node:assert/strict";

import {
  AEO_DIRECT_ANSWERS,
  buildBreadcrumbSchema,
  buildFaqPageSchema,
  buildHomeStructuredData,
  buildPublicPageHead,
  normalizeCanonicalPath,
  PHILIPPINES_SEO_FAQS,
} from "./seo.ts";

test("normalizeCanonicalPath produces clean canonical URLs without query or trailing slash", () => {
  assert.equal(normalizeCanonicalPath("/"), "/");
  assert.equal(normalizeCanonicalPath("/pricing/"), "/pricing");
  assert.equal(normalizeCanonicalPath("/auth?mode=signup#top"), "/auth");
  assert.equal(
    normalizeCanonicalPath("inventory-management-software-philippines"),
    "/inventory-management-software-philippines",
  );
});

test("buildPublicPageHead emits canonical, OpenGraph, Twitter, and JSON-LD @graph metadata", () => {
  const head = buildPublicPageHead({
    title: "Daraven ERP & POS — Offline POS, Inventory & Accounting",
    description:
      "Run POS, inventory, automated accounting, tax compliance, and verified suppliers in one offline-ready system starting with a 14-day free trial.",
    path: "/pricing",
    origin: "https://daraven.com",
    keywords: "POS, inventory software, ERP pricing",
    structuredData: buildHomeStructuredData("https://daraven.com"),
  });

  const canonical = head.links.find((l) => l.rel === "canonical");
  assert.equal(canonical?.href, "https://daraven.com/pricing");

  const ogImage = head.meta.find((m) => m.property === "og:image");
  assert.equal(ogImage?.content, "https://daraven.com/og-share.jpg");

  const robots = head.meta.find((m) => m.name === "robots");
  assert.match(robots?.content ?? "", /index, follow/);
  assert.match(robots?.content ?? "", /max-snippet:-1/);

  assert.equal(head.scripts.length, 1);
  const jsonLd = JSON.parse(head.scripts[0].children);
  assert.equal(jsonLd["@context"], "https://schema.org");
  assert.equal(Array.isArray(jsonLd["@graph"]), true);

  const types = jsonLd["@graph"].map((node: { "@type": string }) => node["@type"]);
  assert.deepEqual(types, ["Organization", "WebSite", "SoftwareApplication", "FAQPage", "HowTo"]);
});

test("buildPublicPageHead marks noIndex routes with noindex, nofollow", () => {
  const head = buildPublicPageHead({
    title: "Admin",
    description: "Private portal.",
    path: "/admin",
    noIndex: true,
  });

  const robots = head.meta.find((m) => m.name === "robots");
  assert.equal(robots?.content, "noindex, nofollow");
});

test("AEO and Philippines FAQ schemas preserve direct non-empty Q&A pairs", () => {
  const faqSchema = buildFaqPageSchema([...AEO_DIRECT_ANSWERS, ...PHILIPPINES_SEO_FAQS]);
  assert.equal(faqSchema["@type"], "FAQPage");
  assert.equal(
    faqSchema.mainEntity.length,
    AEO_DIRECT_ANSWERS.length + PHILIPPINES_SEO_FAQS.length,
  );
  for (const q of faqSchema.mainEntity) {
    assert.ok(q.name.length > 10);
    assert.ok(q.acceptedAnswer.text.length > 40);
  }

  const breadcrumbs = buildBreadcrumbSchema(
    [
      { name: "Home", path: "/" },
      { name: "Philippines Inventory & POS", path: "/inventory-management-software-philippines" },
    ],
    "https://daraven.com",
  );
  assert.equal(
    breadcrumbs.itemListElement[1]?.item,
    "https://daraven.com/inventory-management-software-philippines",
  );
});
