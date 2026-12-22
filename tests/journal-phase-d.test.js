const path = require("path");
const { TiddlyWiki } = require("tiddlywiki");
const { bundleDayjs } = require("../scripts/build-plugin");

const ROOT_DIR = path.resolve(__dirname, "..");

describe("Journal Plugin Phase D: Projectify Hook & 1,000-Day / 10,000-Note Scale Verification", () => {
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

  test("config-gated Projectify -> Task button only renders when Projectify is detected and enabled, and promote-task creates a todo tiddler", () => {
    const testDate = "2026-11-20";
    const projectifyPlugin = "$:/plugins/nico/projectify";
    const hookConfig = "$:/config/Journal/EnableProjectifyHook";
    const createdTaskTitle = "Follow up with design team";

    try {
      $tw.wiki.addTiddler({
        title: testDate,
        tags: "Journal Daily 2026-W47 2026-11 2026",
        text: [
          "<!-- jnote:id=112233 time=11:22 type=note status=inbox -->",
          "!!! 11:22 · Note · [[ProjectAlpha]]",
          "",
          `${createdTaskTitle}\n\nConfirm mobile FAB spacing.`,
          "<!-- /jnote -->",
        ].join("\n"),
      });

      // 1. Hidden when Projectify is not installed
      const htmlWithout = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        `<$tiddler tiddler="${testDate}"><$journal-notes-stream /></$tiddler>`
      );
      expect(htmlWithout).not.toContain("-&gt; Task");

      // 2. Visible when Projectify plugin tiddler is present
      $tw.wiki.addTiddler({
        title: projectifyPlugin,
        "plugin-type": "plugin",
        text: "{}",
      });
      const htmlWith = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        `<$tiddler tiddler="${testDate}"><$journal-notes-stream /></$tiddler>`
      );
      expect(htmlWith).toContain("-&gt; Task");

      // 3. Hidden when user disables hook in config
      $tw.wiki.addTiddler({ title: hookConfig, text: "no" });
      const htmlDisabled = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        `<$tiddler tiddler="${testDate}"><$journal-notes-stream /></$tiddler>`
      );
      expect(htmlDisabled).not.toContain("-&gt; Task");
      $tw.wiki.deleteTiddler(hookConfig);

      // 4. promote-task action creates Projectify todo tiddler and provenance breadcrumb
      runAction(
        `<$action-journal-note action="promote-task" date="${testDate}" id="112233" />`
      );
      const taskTiddler = $tw.wiki.getTiddler(createdTaskTitle);
      expect(taskTiddler).toBeDefined();
      expect(taskTiddler.fields.tags).toEqual(
        expect.arrayContaining(["todo", "ProjectAlpha"])
      );
      expect(taskTiddler.fields["source-journal"]).toBe(testDate);
      expect(taskTiddler.fields.text).toContain("Confirm mobile FAB spacing.");

      const dayText = $tw.wiki.getTiddlerText(testDate);
      expect(dayText).toContain(`promoted to [[${createdTaskTitle}]]`);
    } finally {
      $tw.wiki.deleteTiddler(testDate);
      $tw.wiki.deleteTiddler(projectifyPlugin);
      $tw.wiki.deleteTiddler(hookConfig);
      $tw.wiki.deleteTiddler(createdTaskTitle);
    }
  });

  test("maintains fast Topic stream and Weekly rollup latency on a synthetic 1,000-day / 10,000-note dataset", () => {
    const scaleTopic = "ScaleBenchmarkTopic";
    const createdTitles = [scaleTopic];
    const startYear = 2023;

    try {
      $tw.wiki.addTiddler({ title: scaleTopic, text: "Benchmark topic." });

      // Generate 1,000 daily tiddlers x 10 structured note blocks = 10,000 notes
      for (let d = 0; d < 1000; d++) {
        const dt = new Date(Date.UTC(startYear, 0, 1 + d));
        const iso = dt.toISOString().slice(0, 10);
        const weekTag = d >= 993 ? "2025-W39" : "2024-W01";
        const blocks = [];
        for (let n = 0; n < 10; n++) {
          const hh = String(8 + n).padStart(2, "0");
          const topicSuffix = d % 100 === 0 && n === 0 ? ` · [[${scaleTopic}]]` : "";
          const type = n === 0 ? "decision" : "note";
          const label = n === 0 ? "Decision" : "Note";
          blocks.push(
            `<!-- jnote:id=${hh}0000 time=${hh}:00 type=${type} status=inbox -->\n!!! ${hh}:00 · ${label}${topicSuffix}\n\nSynthetic note ${d}-${n}.\n<!-- /jnote -->`
          );
        }
        $tw.wiki.addTiddler({
          title: iso,
          tags: ["Journal", "Daily", weekTag],
          "journal-date": iso.replace(/-/g, "") + "120000000",
          text: blocks.join("\n\n"),
        });
        createdTitles.push(iso);
      }

      // 1. Measure Topic Journal Notes panel render across 1,000 days / 10,000 notes
      const t0 = performance.now();
      const topicHtml = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        `<$tiddler tiddler="${scaleTopic}">{{||$:/plugins/mblackman/journal/ui/topic-mentions-template}}</$tiddler>`
      );
      const topicMs = performance.now() - t0;

      expect(topicHtml).toContain("journal-topic-panel");
      expect(topicHtml).toContain("Synthetic note 900-0.");
      expect(topicMs).toBeLessThan(500);

      // 2. Measure Weekly rollup query across the 7 days of 2025-W39
      const t1 = performance.now();
      const weeklyRollups = $tw.wiki.filterTiddlers(
        "[tag[Daily]tag[Journal]tag[2025-W39]journal-notes:rollup[]]"
      );
      const weeklyMs = performance.now() - t1;

      expect(weeklyRollups.length).toBe(7);
      expect(weeklyMs).toBeLessThan(150);
    } finally {
      for (const title of createdTitles) {
        $tw.wiki.deleteTiddler(title);
      }
    }
  });
});
