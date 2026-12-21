import assert from "node:assert/strict";
import test from "node:test";
import {
  emptyDocument,
  validateDocument,
  publicationIssues,
  safeLink,
  videoEmbed,
  documentMedia,
  summarize,
  contentSlug,
  EditorialError,
  contentPath,
  contentKinds,
  FORM_DESCRIPTION_LIMIT,
} from "../supabase/functions/_shared/editorial.ts";
import { editorialPageTemplates } from "../supabase/functions/_shared/editorial-pages.ts";

test("new sections and existing-page paths remain bilingual and stable", () => {
  assert.equal(
    contentPath("service", "fr", "nouvelle-expertise"),
    "/services/nouvelle-expertise",
  );
  assert.equal(
    contentPath("application", "en", "new-application"),
    "/en/applications/new-application",
  );
  assert.equal(contentPath("page", "fr", ""), "/");
  assert.equal(contentPath("page", "en", ""), "/en");
  assert.equal(
    contentPath("page", "fr", "a-propos/equipe"),
    "/a-propos/equipe",
  );
  assert.equal(new Set(contentKinds).size, 6);
});
test("each section asks for what its template shows, and no credit line", () => {
  const d = emptyDocument();
  d.title = "Accueil";
  d.summary = "Une introduction scientifique suffisamment développée.";
  assert.deepEqual(publicationIssues(d, "page"), ["review"]);
  d.reviewed = true;
  assert.deepEqual(publicationIssues(d, "page"), []);
  d.cover = {
    mediaId: "17a1a94a-e945-4eb9-8865-2b4dcbeef47a",
    alt: "",
    caption: "",
    credit: "",
    licenceUrl: "",
  };
  assert.deepEqual(publicationIssues(d, "page"), []);
  const service = publicationIssues(d, "service");
  assert(service.includes("field:headline") && service.includes("field:need"));
  assert(!service.includes("cover"));
  d.cover = null;
  assert(publicationIssues(d, "study").includes("cover"));
  assert(!publicationIssues(d, "publication").includes("cover"));
  d.fields = {
    context: "Le contexte.",
    question: "La question ?",
    approach: "L’approche.",
  };
  assert.deepEqual(publicationIssues(d, "study"), ["cover"]);
});
test("template fields keep only the known keys, in safe shapes", () => {
  const d = emptyDocument();
  d.fields = {
    context: "Le contexte.",
    facts: [{ label: "Site", value: "Palavas", extra: "dropped" }],
    source: "https://example.org/rapport",
    ongoing: true,
    unknown: "dropped",
  };
  assert.deepEqual(validateDocument(d, "study").fields, {
    context: "Le contexte.",
    facts: [{ label: "Site", value: "Palavas" }],
    source: "https://example.org/rapport",
    ongoing: true,
  });
  d.fields = { source: "javascript:alert(1)" };
  rejects(() => validateDocument(d, "study"));
  d.fields = { type: "unknown" };
  rejects(() => validateDocument(d, "publication"));
  d.fields = { figures: [{ image: "../../etc/passwd" }] };
  rejects(() => validateDocument(d, "publication"));
  d.fields = {
    figures: [
      {
        image: "cms-media:17a1a94a-e945-4eb9-8865-2b4dcbeef47a",
        label: "Figure 1",
      },
    ],
  };
  assert.deepEqual(documentMedia(validateDocument(d, "publication")), [
    "17a1a94a-e945-4eb9-8865-2b4dcbeef47a",
  ]);
  // Documents saved before template fields existed stay valid.
  const old = emptyDocument() as unknown as Record<string, unknown>;
  delete old.fields;
  assert.deepEqual(validateDocument(old, "article").fields, {});
});
test("the card of an item carries only what other pages show", () => {
  const d = emptyDocument();
  d.fields = { question: "La question ?", context: "Le contexte." };
  const row = summarize(
    {
      id: "1",
      kind: "study",
      locale: "fr",
      slug: "s",
      path: "/etudes-de-cas/s",
      groupId: "g",
      legacyId: null,
      status: "published",
      publishedAt: "",
      updatedAt: "",
    },
    d,
  );
  assert.deepEqual(row.card, { question: "La question ?" });
});
test("editable page registry contains only unique existing public routes", () => {
  assert(editorialPageTemplates.length > 20);
  assert.equal(
    new Set(editorialPageTemplates.map((p) => p.path)).size,
    editorialPageTemplates.length,
  );
  for (const p of editorialPageTemplates) {
    assert(p.path.startsWith("/"));
    assert(!/^\/(?:admin|espace|api)(?:\/|$)/.test(p.path));
    assert(!p.path.includes(".."));
    assert(p.title.trim());
    assert(p.summary.trim());
  }
});
import {
  jpegSize,
  webpSize,
  videoMime,
} from "../supabase/functions/_shared/editorial-media.ts";
function rejects(fn: () => unknown) {
  assert.throws(fn, EditorialError);
}
test("scientific formatting survives validation without HTML", () => {
  const d = emptyDocument();
  d.body = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "Dicentrarchus labrax",
            marks: [{ type: "italic" }],
          },
          { type: "text", text: "2", marks: [{ type: "subscript" }] },
        ],
      },
    ],
  };
  assert.deepEqual(validateDocument(d, "article").body, d.body);
});
test("script links, untrusted players and malformed documents are rejected", () => {
  for (const link of [
    "javascript:alert(1)",
    "data:text/html,x",
    "//evil.example",
    "/\\evil.example",
    "https://a:b@example.com",
  ])
    rejects(() => safeLink(link));
  for (const url of [
    "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "https://example.com/embed/1",
    "javascript:foo",
  ])
    rejects(() => videoEmbed(url));
  const d = emptyDocument();
  d.body = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "paragraph" }] }],
  };
  rejects(() => validateDocument(d, "article"));
  d.body = { type: "doc", content: [{ type: "script", text: "alert(1)" }] };
  rejects(() => validateDocument(d, "article"));
});
test("publication requires a review, its reference and described figures", () => {
  const d = emptyDocument();
  d.title = "Un titre scientifique";
  d.summary = "Un résumé scientifique suffisamment développé.";
  d.body = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "Observation et description des résultats. ".repeat(5),
          },
        ],
      },
    ],
  };
  assert.deepEqual(publicationIssues(d, "article"), ["cover", "review"]);
  assert(publicationIssues(d, "publication").includes("publication_reference"));
  d.reviewed = true;
  d.cover = {
    mediaId: "17a1a94a-e945-4eb9-8865-2b4dcbeef47a",
    alt: "",
    caption: "",
    credit: "",
    licenceUrl: "",
  };
  assert.deepEqual(publicationIssues(d, "article"), []);
  d.body.content!.push({
    type: "figure",
    attrs: { ...d.cover, alt: "" },
  });
  assert.deepEqual(publicationIssues(d, "article"), ["alt"]);
  assert.equal(documentMedia(d).length, 1);
});
test("trusted videos canonicalise to privacy-oriented click-to-load hosts", () => {
  assert.equal(
    videoEmbed("https://youtu.be/dQw4w9WgXcQ").url,
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
  );
  assert.equal(
    videoEmbed("https://vimeo.com/123456789").url,
    "https://player.vimeo.com/video/123456789?dnt=1",
  );
});
test("WebP dimensions and animation limits verified from bytes", () => {
  const bytes = new Uint8Array(32);
  for (const [offset, text] of [
    [0, "RIFF"],
    [8, "WEBP"],
    [12, "VP8X"],
  ] as const)
    for (let i = 0; i < text.length; i++)
      bytes[offset + i] = text.charCodeAt(i);
  bytes[24] = 99;
  bytes[27] = 49;
  assert.deepEqual(webpSize(bytes), { width: 100, height: 50 });
  bytes[20] = 2;
  rejects(() => webpSize(bytes));
  rejects(() => webpSize(new TextEncoder().encode('<svg onload="alert(1)"/>')));
});
test("JPEG sizes are read from the file, and only real JPEGs pass", () => {
  const bytes = new Uint8Array(32);
  bytes.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);
  bytes.set([0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x76, 0x04, 0xb0], 8);
  assert.deepEqual(jpegSize(bytes), { width: 1200, height: 630 });
  rejects(() => jpegSize(new TextEncoder().encode("not a picture at all")));
});
test("video magic and slug boundaries", () => {
  rejects(() => videoMime(new Uint8Array(50)));
  assert.equal(contentSlug("ADNe : étude à Palavas !"), "adne-etude-a-palavas");
  assert.equal(safeLink("/ressources#figures"), "/ressources#figures");
});
test("scientific table spans survive validation without shifting data columns", () => {
  const d = emptyDocument();
  d.body = {
    type: "doc",
    content: [
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableHeader",
                attrs: { colspan: 2, rowspan: 1 },
                content: [
                  {
                    type: "paragraph",
                    content: [{ type: "text", text: "Population A" }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  const n = validateDocument(d, "article").body.content![0].content![0].content![0];
  assert.equal(n.attrs?.colspan, 2);
  d.body.content![0].content![0].content![0].attrs = { colspan: 0, rowspan: 1 };
  rejects(() => validateDocument(d, "article"));
});

test("scientific writing structures contain headings only and cannot pass publication checks as finished text", async () => {
  const { scientificOutline, canStartStructure } =
    await import("../src/portal/editorial/writing.ts");
  for (const kind of ["article", "study", "publication"] as const) {
    for (const locale of ["fr", "en"] as const) {
      const draft = emptyDocument();
      assert(canStartStructure(draft.body));
      draft.body = scientificOutline(kind, locale);
      assert(!canStartStructure(draft.body));
      assert(
        !canStartStructure({
          type: "doc",
          content: [{ type: "figure", attrs: { mediaId: "existing-figure" } }],
        }),
      );
      assert.deepEqual(validateDocument(draft, kind).body, draft.body);
      assert.equal(
        draft.body.content?.filter((n) => n.type === "heading").length,
        4,
      );
      assert.equal(
        draft.body.content
          ?.filter((n) => n.type === "paragraph")
          .every((n) => !n.content?.length),
        true,
      );
      if (kind === "article")
        assert(publicationIssues(draft, kind).includes("body"));
      assert(publicationIssues(draft, kind).includes("review"));
    }
  }
});

test("local draft recovery retains URL-only edits, validates data and requires scientific review again", async () => {
  const { readWritingRecovery } =
    await import("../src/portal/editorial/writing.ts");
  const document = emptyDocument();
  document.reviewed = true;
  const restored = readWritingRecovery(
    JSON.stringify({ document, slug: "new-address" }),
    document,
    "old-address",
    "article",
  );
  assert(restored);
  assert.equal(restored.slug, "new-address");
  assert.equal(restored.document.reviewed, false);
  assert.deepEqual(
    restored.document.body,
    validateDocument(document, "article").body,
  );
  assert.equal(
    readWritingRecovery(
      JSON.stringify({ document, slug: "same" }),
      document,
      "same",
      "article",
    ),
    null,
  );
  assert.equal(
    readWritingRecovery("{broken", document, "same", "article"),
    null,
  );
  assert.equal(
    readWritingRecovery(
      JSON.stringify({ document: { body: { type: "script" } }, slug: "same" }),
      document,
      "same",
      "article",
    ),
    null,
  );
});

test("article keywords, long introductions and native calls to action survive validation", () => {
  const d = emptyDocument();
  d.summary = "Une introduction scientifique. ".repeat(38);
  d.keywords = [" ADN environnemental ", "ADNe", "adn environnemental", ""];
  d.body = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text: "Le texte de cet article." }],
      },
      {
        type: "callToAction",
        attrs: {
          action: "booking",
          label: "Prendre rendez-vous",
          url: "https://evil.example/",
          description: "Not part of a booking button",
        },
      },
      {
        type: "callToAction",
        attrs: { action: "contact", label: "Votre question" },
      },
    ],
  };
  const validated = validateDocument(d, "article");
  assert.equal(validated.summary, d.summary);
  assert.deepEqual(validated.keywords, ["ADN environnemental", "ADNe"]);
  assert.deepEqual(validated.body.content?.[1].attrs, {
    action: "booking",
    label: "Prendre rendez-vous",
  });
  assert.deepEqual(validated.body.content?.[2].attrs, {
    action: "contact",
    label: "Votre question",
  });
  const form = d.body.content![2];
  const label = "Parlons de votre projet d’inventaire";
  const description =
    "Décrivez-nous votre site et ce que vous souhaitez étudier.\nNous vous aiderons à déterminer si une analyse ADN peut compléter vos relevés de terrain.";
  form.attrs = { action: "contact", label, description };
  assert.deepEqual(validateDocument(d, "article").body.content?.[2].attrs, {
    action: "contact",
    label,
    description,
  });
  form.attrs.description = "x".repeat(FORM_DESCRIPTION_LIMIT);
  assert.equal(validateDocument(d, "article").body.content?.[2].attrs?.description, form.attrs.description);
  form.attrs.description += "x";
  rejects(() => validateDocument(d, "article"));
  form.attrs.description = { text: description };
  rejects(() => validateDocument(d, "article"));
  form.attrs.description = " \n ";
  assert.deepEqual(validateDocument(d, "article").body.content?.[2].attrs, {
    action: "contact",
    label,
  });
  rejects(() =>
    validateDocument({ ...d, summary: "x".repeat(2001) }, "article"),
  );
  rejects(() => validateDocument({ ...d, body: emptyDocument().body }, "page"));
  rejects(() =>
    validateDocument(
      {
        ...d,
        body: {
          type: "doc",
          content: [{ type: "callToAction", attrs: { action: "script" } }],
        },
      },
      "article",
    ),
  );
  rejects(() =>
    validateDocument(
      { ...d, keywords: Array.from({ length: 13 }, (_, i) => `mot ${i}`) },
      "article",
    ),
  );
  const row = summarize(
    {
      id: "1",
      kind: "article",
      locale: "fr",
      path: "/ressources/adne",
      slug: "adne",
      groupId: "g",
      legacyId: null,
      status: "published",
      publishedAt: "",
      updatedAt: "",
    },
    validated,
  );
  assert.deepEqual(row.keywords, validated.keywords);
});

import { linkArticleBody } from "../src/editorial/article-links.ts";
import type {
  ContentNode,
  EditorialSummary,
} from "../supabase/functions/_shared/editorial.ts";
test("article internal links are longest phrase first, unique, language-safe and respect authors' links", () => {
  const target = (
    path: string,
    keywords: string[],
    extra: Partial<EditorialSummary> = {},
  ): EditorialSummary => ({
    ...summarize(
      {
        id: path,
        kind: "article",
        locale: "fr",
        path,
        slug: path,
        groupId: path,
        legacyId: null,
        status: "published",
        publishedAt: "",
        updatedAt: "",
      },
      { ...emptyDocument(), keywords },
    ),
    ...extra,
  });
  const source = "/ressources/source",
    destination = "/ressources/c1-09",
    manual = "/ressources/manually-linked";
  const rows = [
    target(source, ["inventaire"]),
    target(destination, ["ADN environnemental", "ADNe"]),
    target("/ressources/dna", ["ADN"]),
    target(manual, ["poisson"]),
    target("/ressources/dup1", ["ambigu"]),
    target("/ressources/dup2", ["ambigu"]),
    target("/ressources/withdrawn", ["retiré"], { status: "withdrawn" }),
    target("/en/resources/deep", ["profond"], { locale: "en" }),
  ];
  const body: ContentNode = {
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "ADN environnemental" }],
      },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Un ADN " },
          { type: "text", text: "environnemental", marks: [{ type: "bold" }] },
          {
            type: "text",
            text: " (ADNe). L'ADN, ADNextra, inventaire, poisson, ambigu, retiré, profond.",
          },
        ],
      },
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "Poisson",
            marks: [{ type: "link", attrs: { href: manual } }],
          },
        ],
      },
    ],
  };
  const result = linkArticleBody(body, rows, "fr", source);
  assert.deepEqual(
    [...result.linked],
    [
      [destination, "ADN environnemental"],
      ["/ressources/dna", "ADN"],
    ],
  );
  assert.deepEqual(result.body.content?.[0], body.content?.[0]);
  assert.deepEqual(result.body.content?.[2], body.content?.[2]);
  const fragments = result.body.content?.[1].content ?? [];
  assert.equal(
    fragments.map((node) => node.text).join(""),
    body.content?.[1].content?.map((node) => node.text).join(""),
  );
  assert(
    fragments
      .find((node) => node.text === "environnemental")
      ?.marks?.some((mark) => mark.type === "bold"),
  );
  assert.equal(
    fragments
      .filter((node) =>
        node.marks?.some((mark) => mark.attrs?.href === destination),
      )
      .map((node) => node.text)
      .join(""),
    "ADN environnemental",
  );
  const withoutTarget = linkArticleBody(
    body,
    rows.map((row) =>
      row.path === destination ? { ...row, status: "withdrawn" } : row,
    ),
    "fr",
    source,
  );
  assert(!withoutTarget.linked.has(destination));
});
