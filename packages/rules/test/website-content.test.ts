import { test } from "node:test";
import assert from "node:assert/strict";
import { applyWebsiteChanges, countChanges, readWebsiteChanges, sectionOf, WEBSITE_DEFAULTS, websiteProblem } from "../src/website-content";

test("nothing saved: the design's content", () => {
  const c = readWebsiteChanges(null);
  assert.equal(countChanges(c), 0);
  assert.deepEqual(applyWebsiteChanges(c), WEBSITE_DEFAULTS);
});

test("only real differences are kept", () => {
  const c = readWebsiteChanges({
    texts: { en: { hero_l1: "New headline", tagline: WEBSITE_DEFAULTS.texts.en.tagline, unknown_key: "x", about_title: "  " }, ar: { hero_l1: "عنوان" } },
    services: { c1: { en: { title: "Deep clean", text: WEBSITE_DEFAULTS.services.c[0].en.text } }, nope: { en: { title: "x" } } },
  });
  assert.deepEqual(c.texts, { en: { hero_l1: "New headline" }, ar: { hero_l1: "عنوان" } });
  assert.deepEqual(c.services, { c1: { en: { title: "Deep clean" } } });
  const site = applyWebsiteChanges(c);
  assert.equal(site.texts.en.hero_l1, "New headline");
  assert.equal(site.texts.en.tagline, WEBSITE_DEFAULTS.texts.en.tagline);
  assert.equal(site.services.c[0].en.title, "Deep clean");
  assert.equal(site.services.c[0].en.text, WEBSITE_DEFAULTS.services.c[0].en.text);
  assert.equal(site.services.c[0].ar.title, WEBSITE_DEFAULTS.services.c[0].ar.title);
});

test("lists: unsafe links and pictures dropped, one link per network", () => {
  const c = readWebsiteChanges({
    social: [
      { k: "instagram", url: "https://instagram.com/a", handle: "@a" },
      { k: "instagram", url: "https://instagram.com/b", handle: "@b" },
      { k: "tiktok", url: "javascript:alert(1)", handle: "x" },
      { k: "myspace", url: "https://x.com", handle: "x" },
    ],
    partners: [
      { name: "A", img: "/img/p-3m.webp" },
      { name: "B", img: "https://admin-api.cleany.qa/media/website/a.webp", logoId: "0b9a3c84-5c43-4c55-9d6b-1d2a2a6f1e11" },
      { name: "C", img: "data:image/png;base64,AAA" },
      { name: "", img: "/img/p-3m.webp" },
    ],
  });
  assert.deepEqual(c.social, [{ k: "instagram", url: "https://instagram.com/a", handle: "@a" }]);
  assert.deepEqual(c.partners?.map((p) => p.name), ["A", "B"]);
  assert.equal(c.partners?.[1].logoId, "0b9a3c84-5c43-4c55-9d6b-1d2a2a6f1e11");
});

test("contact details have to work", () => {
  const ok = readWebsiteChanges({ contact: { phone: "+974 3133 3973", whatsapp: "+974 3133-3973", email: "info@cleany.qa" } });
  assert.equal(ok.contact?.whatsapp, "97431333973");
  assert.equal(websiteProblem(ok), null);
  assert.equal(websiteProblem(readWebsiteChanges({ contact: { phone: "+974 3133 3973", whatsapp: "974", email: "info@cleany.qa" } }))?.code, "BAD_WHATSAPP");
  assert.equal(websiteProblem(readWebsiteChanges({ contact: { phone: "+974 3133 3973", whatsapp: "97431333973", email: "info" } }))?.code, "BAD_EMAIL");
});

test("every text key has a section", () => {
  assert.equal(sectionOf("hero_l1"), "hero");
  assert.equal(sectionOf("wa_notes"), "request");
  assert.equal(sectionOf("soc_ig"), "footer");
  const general = Object.keys(WEBSITE_DEFAULTS.texts.en).filter((k) => sectionOf(k) === "general");
  assert.ok(general.length <= 3, `left in general: ${general.join(", ")}`);
});
