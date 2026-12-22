const path = require("path");
const { TiddlyWiki } = require("tiddlywiki");
const { bundleDayjs } = require("../scripts/build-plugin");

const ROOT_DIR = path.resolve(__dirname, "..");

describe("Journal Plugin Phase B: Structured Notes, Stream Widget & Global Quick Capture", () => {
  let $tw;

  beforeAll(() => {
    bundleDayjs();
    process.env.TIDDLYWIKI_PLUGIN_PATH = path.join(ROOT_DIR, "plugins");
    $tw = TiddlyWiki();
    $tw.boot.argv = [path.join(ROOT_DIR, "demo")];
    $tw.boot.boot();
    global.$tw = $tw;
    if ($tw.syncer) {
      if ($tw.syncer.pollTimerId) {
        clearInterval($tw.syncer.pollTimerId);
      }
      $tw.syncer.syncadaptor = { isReady: () => false };
    }
  });

  afterAll(() => {
    delete global.$tw;
  });

  test("registers all 6 built-in NoteType shadow configs and Phase B UI/module shadows", () => {
    const expectedNoteTypes = [
      "$:/config/Journal/NoteType/note",
      "$:/config/Journal/NoteType/idea",
      "$:/config/Journal/NoteType/decision",
      "$:/config/Journal/NoteType/meeting",
      "$:/config/Journal/NoteType/question",
      "$:/config/Journal/NoteType/link",
    ];
    for (const title of expectedNoteTypes) {
      expect($tw.wiki.isShadowTiddler(title)).toBe(true);
      const t = $tw.wiki.getTiddler(title);
      expect(t.fields.tags).toContain("$:/tags/Journal/NoteType");
      expect(t.fields["note-type-id"]).toBeTruthy();
      expect(t.fields["note-shorthand"]).toMatch(/^\/[a-z]+$/);
    }

    const expectedModules = [
      "$:/plugins/mblackman/journal/utils/note-blocks.js",
      "$:/plugins/mblackman/journal/filters/journal-notes.js",
      "$:/plugins/mblackman/journal/widgets/action-journal-note.js",
      "$:/plugins/mblackman/journal/widgets/journal-notes-stream.js",
      "$:/plugins/mblackman/journal/ui/quick-capture-overlay",
      "$:/plugins/mblackman/journal/ui/quick-capture-button",
      "$:/plugins/mblackman/journal/ui/view-toolbar-capture",
      "$:/plugins/mblackman/journal/ui/mobile-fab",
      "$:/plugins/mblackman/journal/ui/shortcuts/quick-capture",
    ];
    for (const title of expectedModules) {
      expect($tw.wiki.isShadowTiddler(title)).toBe(true);
    }
  });

  test("note-blocks utility parses structured blocks, extracts inline WikiLink topics, handles unclosed blocks defensively, and preserves freeform prose", () => {
    const noteBlocks = $tw.modules.execute(
      "$:/plugins/mblackman/journal/utils/note-blocks.js"
    );

    const sample = [
      "Morning freeform narrative.",
      "",
      "<!-- jnote:id=091500 time=09:15 type=decision status=inbox -->",
      "!!! 09:15 · Decision · [[ProjectAlpha]]",
      "",
      "Decided to cache queries for [[ProjectAlpha]] and [[Cache Layer|Caching]].",
      "",
      "* Benchmark cold vs warm",
      "<!-- /jnote -->",
      "",
      "<!-- jnote:id=110000 time=11:00 type=question status=inbox -->",
      "!!! 11:00 · Question",
      "",
      "Unclosed block should still parse cleanly without eating next block.",
      "",
      "<!-- jnote:id=143000 time=14:30 type=idea status=promoted target=\"Caching Spec\" -->",
      "* ''14:30'' · Idea · promoted to [[Caching Spec]]",
      "<!-- /jnote -->",
    ].join("\n");

    const parsed = noteBlocks.parseNoteBlocks(sample);
    expect(parsed.freeform).toBe("Morning freeform narrative.");
    expect(parsed.blocks).toHaveLength(3);

    expect(parsed.blocks[0]).toMatchObject({
      id: "091500",
      time: "09:15",
      type: "decision",
      status: "inbox",
      topics: ["ProjectAlpha", "Caching"],
    });
    expect(parsed.blocks[0].body).toContain("* Benchmark cold vs warm");

    expect(parsed.blocks[1]).toMatchObject({
      id: "110000",
      time: "11:00",
      type: "question",
      status: "inbox",
      topics: [],
    });

    expect(parsed.blocks[2]).toMatchObject({
      id: "143000",
      time: "14:30",
      type: "idea",
      status: "promoted",
      target: "Caching Spec",
      topics: ["Caching Spec"],
    });
  });

  test("action-journal-note appends structured blocks with shorthand detection, draft-safe routing, update, delete, and reflection bridge", () => {
    const testDate = "2026-11-01";
    const tempText = `$:/temp/journal/test-note-text`;
    const noteBlocks = $tw.modules.execute(
      "$:/plugins/mblackman/journal/utils/note-blocks.js"
    );

    const runAction = (wikitext) => {
      const parser = $tw.wiki.parseText("text/vnd.tiddlywiki", wikitext);
      const widgetNode = $tw.wiki.makeWidget(parser, {
        document: $tw.fakeDocument,
      });
      const container = $tw.fakeDocument.createElement("div");
      widgetNode.render(container, null);
      widgetNode.invokeActions(widgetNode, {});
    };

    try {
      // 1. Append with /d shorthand and topic
      $tw.wiki.addTiddler({
        title: tempText,
        text: "/d Use pure WikiText blocks\n\n* Keep Relink working",
      });
      runAction(
        `<$action-journal-note action="append" date="${testDate}" tempTiddler="${tempText}" topics="[[ProjectAlpha]]" />`
      );

      const tiddler = $tw.wiki.getTiddler(testDate);
      expect(tiddler).toBeDefined();
      expect(tiddler.fields.tags).toEqual(
        expect.arrayContaining(["Journal", "Daily"])
      );
      expect($tw.wiki.getTiddlerText(tempText)).toBe("");

      // Native links[] works on the pure WikiText block!
      expect($tw.wiki.filterTiddlers(`[[${testDate}]links[]]`)).toContain(
        "ProjectAlpha"
      );

      let parsed = noteBlocks.parseNoteBlocks(tiddler.fields.text);
      expect(parsed.blocks).toHaveLength(1);
      expect(parsed.blocks[0].type).toBe("decision");
      expect(parsed.blocks[0].body).toContain("Use pure WikiText blocks");
      expect(parsed.blocks[0].body).not.toContain("/d ");
      const firstId = parsed.blocks[0].id;

      // 2. Reflection bridge: copy note to wins-log
      runAction(
        `<$action-journal-note action="to-reflection" date="${testDate}" id="${firstId}" targetField="wins-log" />`
      );
      expect($tw.wiki.getTiddler(testDate).fields["wins-log"]).toContain(
        "* Use pure WikiText blocks"
      );

      // 3. Update block body and type
      runAction(
        `<$action-journal-note action="update" date="${testDate}" id="${firstId}" type="idea" text="Updated body text for [[ProjectBeta]]" />`
      );
      parsed = noteBlocks.parseNoteBlocks($tw.wiki.getTiddlerText(testDate));
      expect(parsed.blocks[0].type).toBe("idea");
      expect(parsed.blocks[0].body).toBe("Updated body text for [[ProjectBeta]]");
      expect(parsed.blocks[0].topics).toContain("ProjectBeta");

      // 4. Draft-safe append while draft is open
      const draftTitle = `Draft of '${testDate}'`;
      $tw.wiki.addTiddler({
        title: draftTitle,
        "draft.of": testDate,
        "draft.title": testDate,
        text: "Draft content only.",
      });
      runAction(
        `<$action-journal-note action="append" date="${testDate}" text="Note captured during draft edit" type="question" />`
      );
      expect($tw.wiki.getTiddlerText(draftTitle)).toContain(
        "Note captured during draft edit"
      );
      expect($tw.wiki.getTiddlerText(testDate)).not.toContain(
        "Note captured during draft edit"
      );
      $tw.wiki.deleteTiddler(draftTitle);

      // 5. Delete block
      runAction(
        `<$action-journal-note action="delete" date="${testDate}" id="${firstId}" />`
      );
      parsed = noteBlocks.parseNoteBlocks($tw.wiki.getTiddlerText(testDate));
      expect(parsed.blocks).toHaveLength(0);
    } finally {
      $tw.wiki.deleteTiddler(testDate);
      $tw.wiki.deleteTiddler(`Draft of '${testDate}'`);
      $tw.wiki.deleteTiddler(tempText);
    }
  });

  test("journal-notes filter operator queries blocks by type, topic, unlinked, open, and rollup", () => {
    const testDate = "2026-11-02";
    try {
      $tw.wiki.addTiddler({
        title: testDate,
        tags: "Journal Daily",
        text: [
          "<!-- jnote:id=090000 time=09:00 type=decision status=inbox -->",
          "!!! 09:00 · Decision · [[Alpha]]",
          "",
          "Shipped [[Alpha]].",
          "<!-- /jnote -->",
          "",
          "<!-- jnote:id=100000 time=10:00 type=question status=inbox -->",
          "!!! 10:00 · Question",
          "",
          "Open unlinked question?",
          "<!-- /jnote -->",
          "",
          "<!-- jnote:id=110000 time=11:00 type=note status=inbox -->",
          "!!! 11:00 · Note",
          "",
          "Plain unlinked note.",
          "<!-- /jnote -->",
        ].join("\n"),
      });

      expect($tw.wiki.filterTiddlers(`[[${testDate}]journal-notes:ids[]]`)).toEqual([
        `${testDate}::090000`,
        `${testDate}::100000`,
        `${testDate}::110000`,
      ]);
      expect($tw.wiki.filterTiddlers(`[[${testDate}]journal-notes:type[decision]]`)).toEqual([
        `${testDate}::090000`,
      ]);
      expect($tw.wiki.filterTiddlers(`[[${testDate}]journal-notes:topic[Alpha]]`)).toEqual([
        `${testDate}::090000`,
      ]);
      expect($tw.wiki.filterTiddlers(`[[${testDate}]journal-notes:unlinked[]]`)).toEqual([
        `${testDate}::100000`,
        `${testDate}::110000`,
      ]);
      expect($tw.wiki.filterTiddlers(`[[${testDate}]journal-notes:open[]]`)).toEqual([
        `${testDate}::100000`,
      ]);
      expect($tw.wiki.filterTiddlers(`[[${testDate}]journal-notes:rollup[]]`)).toEqual([
        `${testDate}::090000`,
        `${testDate}::100000`,
      ]);
    } finally {
      $tw.wiki.deleteTiddler(testDate);
    }
  });

  test("journal-notes-stream widget renders structured note cards newest-first by default and preserves legacy prose", () => {
    const testDate = "2026-11-03";
    try {
      $tw.wiki.addTiddler({
        title: testDate,
        tags: "Journal Daily",
        text: [
          "Legacy prose note.",
          "",
          "<!-- jnote:id=080000 time=08:00 type=note status=inbox -->",
          "!!! 08:00 · Note",
          "",
          "Earlier morning note",
          "<!-- /jnote -->",
          "",
          "<!-- jnote:id=160000 time=16:00 type=decision status=inbox -->",
          "!!! 16:00 · Decision · [[Alpha]]",
          "",
          "Later afternoon decision",
          "<!-- /jnote -->",
        ].join("\n"),
      });

      const html = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        `<$tiddler tiddler="${testDate}"><$journal-notes-stream /></$tiddler>`
      );

      expect(html).toContain("journal-note-card");
      expect(html).toContain("Legacy prose note.");
      expect(html).toContain("Decision");
      expect(html).toContain("Alpha");
      expect(html).toContain("Needs Triage (1)");
      // Newest-first ordering: 16:00 appears before 08:00
      expect(html.indexOf("Later afternoon decision")).toBeLessThan(
        html.indexOf("Earlier morning note")
      );

      // Activating Needs Triage chip shows only unlinked/open notes
      const filterState = `$:/state/journal/notes-filter/${testDate}`;
      try {
        $tw.wiki.addTiddler({ title: filterState, text: "__triage__" });
        const triagedHtml = $tw.wiki.renderText(
          "text/html",
          "text/vnd.tiddlywiki",
          `<$tiddler tiddler="${testDate}"><$journal-notes-stream /></$tiddler>`
        );
        expect(triagedHtml).toContain("Earlier morning note");
        expect(triagedHtml).not.toContain("Later afternoon decision");
      } finally {
        $tw.wiki.deleteTiddler(filterState);
      }
    } finally {
      $tw.wiki.deleteTiddler(testDate);
    }
  });

  test("Global Quick Capture overlay renders when open with textarea composer, type chips, and context topic suggestions", () => {
    const openState = "$:/state/journal/quick-capture-open";
    const historyTitle = "$:/HistoryList";
    const prevHistory = $tw.wiki.getTiddler(historyTitle);

    try {
      $tw.wiki.addTiddler({ title: "ActiveProjectTopic", text: "Topic body" });
      $tw.wiki.addTiddler({
        title: historyTitle,
        "current-tiddler": "ActiveProjectTopic",
      });
      $tw.wiki.addTiddler({ title: openState, text: "yes" });

      const html = $tw.wiki.renderTiddler(
        "text/html",
        "$:/plugins/mblackman/journal/ui/quick-capture-overlay"
      );

      expect(html).toContain("journal-capture-overlay");
      expect(html).toContain("<textarea");
      expect(html).toContain("Decision");
      expect(html).toContain("ActiveProjectTopic");
      expect(html).not.toContain("journal-topic-chip-selected");

      // Dashboard composer must not enlist the dashboard's own wikitext as selected topic chips
      const dashHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/plugins/mblackman/journal/dashboard"
      );
      expect(dashHtml).not.toContain("journal-topic-chip-selected");
      expect(dashHtml).not.toContain("\\whitespace");
    } finally {
      $tw.wiki.deleteTiddler(openState);
      $tw.wiki.deleteTiddler("ActiveProjectTopic");
      if (prevHistory) {
        $tw.wiki.addTiddler(prevHistory);
      } else {
        $tw.wiki.deleteTiddler(historyTitle);
      }
    }
  });
});
