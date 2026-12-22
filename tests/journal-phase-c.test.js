const path = require("path");
const { TiddlyWiki } = require("tiddlywiki");
const { bundleDayjs } = require("../scripts/build-plugin");

const ROOT_DIR = path.resolve(__dirname, "..");

describe("Journal Plugin Phase C: Topic Streams, Promote/File, Triage Radar & Roll-ups", () => {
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

  const runAction = (wikitext) => {
    const parser = $tw.wiki.parseText("text/vnd.tiddlywiki", wikitext);
    const widgetNode = $tw.wiki.makeWidget(parser, {
      document: $tw.fakeDocument,
    });
    const container = $tw.fakeDocument.createElement("div");
    widgetNode.render(container, null);
    widgetNode.invokeActions(widgetNode, {});
  };

  test("registers Phase C UI shadows (topic-mentions-template, promote-modal, triage-panel)", () => {
    expect(
      $tw.wiki.isShadowTiddler(
        "$:/plugins/mblackman/journal/ui/topic-mentions-template"
      )
    ).toBe(true);
    expect(
      $tw.wiki.isShadowTiddler("$:/plugins/mblackman/journal/ui/promote-modal")
    ).toBe(true);
    expect(
      $tw.wiki.isShadowTiddler("$:/plugins/mblackman/journal/ui/triage-panel")
    ).toBe(true);

    const topicTemplate = $tw.wiki.getTiddler(
      "$:/plugins/mblackman/journal/ui/topic-mentions-template"
    );
    expect(topicTemplate.fields.tags).toContain("$:/tags/ViewTemplate");
    expect(topicTemplate.fields["list-after"]).toBe(
      "$:/core/ui/ViewTemplate/body"
    );
  });

  test("promote action creates standalone evergreen tiddler and replaces Tier 1 block with provenance breadcrumb", () => {
    const testDate = "2026-11-10";
    const promotedTitle = "ProjectAlpha Caching Decision";
    const noteBlocks = $tw.modules.execute(
      "$:/plugins/mblackman/journal/utils/note-blocks.js"
    );

    try {
      $tw.wiki.addTiddler({
        title: testDate,
        tags: "Journal Daily 2026-W46 2026-11 2026",
        "journal-date": "20261110120000000",
        text: [
          "<!-- jnote:id=143208 time=14:32 type=decision status=inbox -->",
          "!!! 14:32 · Decision · [[ProjectAlpha]]",
          "",
          "Cache query results per session.",
          "<!-- /jnote -->",
        ].join("\n"),
      });

      runAction(
        `<$action-journal-note action="promote" date="${testDate}" id="143208" targetTitle="${promotedTitle}" tags="ProjectAlpha Architecture" />`
      );

      // Promoted standalone tiddler exists with clean body and provenance
      const promoted = $tw.wiki.getTiddler(promotedTitle);
      expect(promoted).toBeDefined();
      expect(promoted.fields.text).toBe("Cache query results per session.");
      expect(promoted.fields["source-journal"]).toBe(testDate);
      expect(promoted.fields["note-type"]).toBe("decision");
      expect(promoted.fields.tags).toEqual(
        expect.arrayContaining(["ProjectAlpha", "Architecture"])
      );

      // Tier 1 block in YYYY-MM-DD is replaced by compact provenance breadcrumb (no diverging copy)
      const dayText = $tw.wiki.getTiddlerText(testDate);
      expect(dayText).toContain(`status=promoted target="${promotedTitle}"`);
      expect(dayText).toContain(`promoted to [[${promotedTitle}]]`);
      expect(dayText).not.toContain("Cache query results per session.");

      const parsed = noteBlocks.parseNoteBlocks(dayText);
      expect(parsed.blocks[0].status).toBe("promoted");
      expect(parsed.blocks[0].target).toBe(promotedTitle);
    } finally {
      $tw.wiki.deleteTiddler(testDate);
      $tw.wiki.deleteTiddler(promotedTitle);
    }
  });

  test("file action appends dated note to existing topic tiddler and leaves provenance breadcrumb in daily journal", () => {
    const testDate = "2026-11-11";
    const topicTitle = "PhaseCFilingTarget";

    try {
      $tw.wiki.addTiddler({
        title: topicTitle,
        text: "Existing topic overview.",
      });
      $tw.wiki.addTiddler({
        title: testDate,
        tags: "Journal Daily 2026-W46 2026-11 2026",
        text: [
          "<!-- jnote:id=101500 time=10:15 type=meeting status=inbox -->",
          "!!! 10:15 · Meeting",
          "",
          "Agreed on Q4 API freeze date.",
          "<!-- /jnote -->",
        ].join("\n"),
      });

      runAction(
        `<$action-journal-note action="file" date="${testDate}" id="101500" targetTitle="${topicTitle}" />`
      );

      const topicText = $tw.wiki.getTiddlerText(topicTitle);
      expect(topicText).toContain("Existing topic overview.");
      expect(topicText).toContain(`[[${testDate}]]`);
      expect(topicText).toContain("Agreed on Q4 API freeze date.");

      const dayText = $tw.wiki.getTiddlerText(testDate);
      expect(dayText).toContain(`status=filed target=${topicTitle}`);
      expect(dayText).toContain(`filed to [[${topicTitle}]]`);
      expect(dayText).not.toContain("Agreed on Q4 API freeze date.");
    } finally {
      $tw.wiki.deleteTiddler(testDate);
      $tw.wiki.deleteTiddler(topicTitle);
    }
  });

  test("Universal Topic Journal Notes ViewTemplate stays quiet when empty and surfaces daily note blocks + reflection mentions when populated", () => {
    const emptyTopic = "PhaseCEmptyTopic";
    const activeTopic = "PhaseCActiveTopic";
    const testDate = "2026-11-12";

    try {
      $tw.wiki.addTiddler({ title: emptyTopic, text: "No journal links here." });
      $tw.wiki.addTiddler({ title: activeTopic, text: "Active project topic." });
      $tw.wiki.addTiddler({
        title: testDate,
        tags: "Journal Daily 2026-W46 2026-11 2026",
        "journal-date": "20261112120000000",
        highlight: `Shipped milestone for [[${activeTopic}]]`,
        text: [
          "<!-- jnote:id=130000 time=13:00 type=decision status=inbox -->",
          `!!! 13:00 · Decision · [[${activeTopic}]]`,
          "",
          "Switched indexing to native backlinks.",
          "<!-- /jnote -->",
        ].join("\n"),
      });

      const emptyHtml = $tw.wiki
        .renderText(
          "text/html",
          "text/vnd.tiddlywiki",
          `<$tiddler tiddler="${emptyTopic}">{{||$:/plugins/mblackman/journal/ui/topic-mentions-template}}</$tiddler>`
        )
        .trim();
      expect(emptyHtml).not.toContain("journal-topic-panel");
      expect(emptyHtml).not.toContain("Journal Notes");

      const activeHtml = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        `<$tiddler tiddler="${activeTopic}">{{||$:/plugins/mblackman/journal/ui/topic-mentions-template}}</$tiddler>`
      );
      expect(activeHtml).toContain("journal-topic-panel");
      expect(activeHtml).toContain("Journal Notes");
      expect(activeHtml).toContain(testDate);
      expect(activeHtml).toContain("Switched indexing to native backlinks.");
      expect(activeHtml).toContain("Shipped milestone for");
    } finally {
      $tw.wiki.deleteTiddler(emptyTopic);
      $tw.wiki.deleteTiddler(activeTopic);
      $tw.wiki.deleteTiddler(testDate);
    }
  });

  test("Anti-Loss Triage Radar flags unlinked inbox notes and open questions while ignoring linked non-open notes", () => {
    const testDate = "2026-11-13";
    try {
      $tw.wiki.addTiddler({
        title: testDate,
        tags: "Journal Daily 2026-W46 2026-11 2026",
        text: [
          "<!-- jnote:id=090000 time=09:00 type=decision status=inbox -->",
          "!!! 09:00 · Decision · [[LinkedTopic]]",
          "",
          "Already linked decision should not nag.",
          "<!-- /jnote -->",
          "",
          "<!-- jnote:id=100000 time=10:00 type=note status=inbox -->",
          "!!! 10:00 · Note",
          "",
          "Orphan unlinked thought to triage.",
          "<!-- /jnote -->",
          "",
          "<!-- jnote:id=110000 time=11:00 type=question status=inbox -->",
          "!!! 11:00 · Question · [[LinkedTopic]]",
          "",
          "Unresolved open question to follow up?",
          "<!-- /jnote -->",
        ].join("\n"),
      });

      const triageHtml = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        `<$let triageScope="${testDate}">{{$:/plugins/mblackman/journal/ui/triage-panel}}</$let>`
      );
      expect(triageHtml).toContain("journal-triage-radar");
      expect(triageHtml).toContain("Orphan unlinked thought to triage.");
      expect(triageHtml).toContain("Unresolved open question to follow up?");
      expect(triageHtml).not.toContain("Already linked decision should not nag.");
    } finally {
      $tw.wiki.deleteTiddler(testDate);
    }
  });

  test("Weekly and Monthly templates roll up key notes and open questions from daily entries", () => {
    const weekTitle = "2026-W47";
    const monthTitle = "2026-11";
    const dayTitle = "2026-11-18";

    try {
      $tw.wiki.addTiddler({
        title: weekTitle,
        tags: `Journal Weekly ${monthTitle} 2026`,
        "journal-date": "20261118120000000",
        year: "2026",
        month: monthTitle,
      });
      $tw.wiki.addTiddler({
        title: monthTitle,
        tags: "Journal Monthly 2026",
        "journal-date": "20261101120000000",
        year: "2026",
      });
      $tw.wiki.addTiddler({
        title: dayTitle,
        tags: `Journal Daily ${weekTitle} ${monthTitle} 2026`,
        "journal-date": "20261118120000000",
        year: "2026",
        month: monthTitle,
        week: weekTitle,
        text: [
          "<!-- jnote:id=140000 time=14:00 type=decision status=inbox -->",
          "!!! 14:00 · Decision · [[Roadmap]]",
          "",
          "Shipped Phase C roll-ups.",
          "<!-- /jnote -->",
          "",
          "<!-- jnote:id=150000 time=15:00 type=question status=inbox -->",
          "!!! 15:00 · Question",
          "",
          "Should we benchmark 10k notes?",
          "<!-- /jnote -->",
        ].join("\n"),
      });

      const weekHtml = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        `<$tiddler tiddler="${weekTitle}"><$let storyTiddler="${weekTitle}">{{||$:/plugins/mblackman/journal/ui/templates/weekly-journal}}</$let></$tiddler>`
      );
      expect(weekHtml).toContain("Key Notes &amp; Open Threads");
      expect(weekHtml).toContain("Shipped Phase C roll-ups.");
      expect(weekHtml).toContain("Should we benchmark 10k notes?");

      const monthHtml = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        `<$tiddler tiddler="${monthTitle}"><$let storyTiddler="${monthTitle}">{{||$:/plugins/mblackman/journal/ui/templates/monthly-journal}}</$let></$tiddler>`
      );
      expect(monthHtml).toContain("Key Notes &amp; Decisions");
      expect(monthHtml).toContain("Shipped Phase C roll-ups.");
    } finally {
      $tw.wiki.deleteTiddler(weekTitle);
      $tw.wiki.deleteTiddler(monthTitle);
      $tw.wiki.deleteTiddler(dayTitle);
    }
  });
});
