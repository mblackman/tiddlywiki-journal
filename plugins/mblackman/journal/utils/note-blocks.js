/*\
title: $:/plugins/mblackman/journal/utils/note-blocks.js
type: application/javascript
module-type: library

Pure WikiText + HTML comment marker parser, serializer, and draft-safe mutator
for structured Tier 1 daily note blocks inside YYYY-MM-DD journal tiddlers.
\*/

(function () {
  "use strict";

  var dayjs = require("$:/plugins/mblackman/journal/lib/dayjs.js");

  var DEFAULT_NOTE_TYPES = [
    { id: "note", caption: "Note", shorthand: "/n", rollup: false, openThread: false, order: 10 },
    { id: "idea", caption: "Idea", shorthand: "/i", rollup: true, openThread: false, order: 20 },
    { id: "decision", caption: "Decision", shorthand: "/d", rollup: true, openThread: false, order: 30 },
    { id: "meeting", caption: "Meeting", shorthand: "/m", rollup: true, openThread: false, order: 40 },
    { id: "question", caption: "Question", shorthand: "/q", rollup: true, openThread: true, order: 50 },
    { id: "link", caption: "Link", shorthand: "/l", rollup: false, openThread: false, order: 60 },
  ];

  function parseAttributes(raw) {
    var attrs = {};
    if (!raw) return attrs;
    var re = /([a-zA-Z0-9_-]+)=(?:"((?:[^"\\]|\\.)*)"|([^\s]+))/g;
    var m;
    while ((m = re.exec(raw)) !== null) {
      var key = m[1];
      var val = m[2] !== undefined ? m[2].replace(/\\"/g, '"') : m[3];
      attrs[key] = val;
    }
    return attrs;
  }

  function formatAttrValue(val) {
    var s = String(val || "");
    if (/[\s"<>]/.test(s) || s === "") {
      return '"' + s.replace(/"/g, '\\"') + '"';
    }
    return s;
  }

  function extractWikiLinks(text) {
    if (!text) return [];
    var seen = Object.create(null);
    var links = [];
    var re = /\[\[([^\[\]|]+)(?:\|([^\[\]]+))?\]\]/g;
    var m;
    while ((m = re.exec(text)) !== null) {
      var target = (m[2] !== undefined ? m[2] : m[1]).trim();
      if (!target) continue;
      if (/^(?:https?:|mailto:|ftp:|#)/i.test(target)) continue;
      if (!seen[target]) {
        seen[target] = true;
        links.push(target);
      }
    }
    return links;
  }

  function parseNoteBlocks(text) {
    if (!text || typeof text !== "string") {
      return { freeform: "", blocks: [] };
    }

    var openRe = /<!--\s*jnote:([\s\S]*?)-->/g;
    var closeRe = /<!--\s*\/jnote\s*-->/g;
    var openMatches = [];
    var m;
    while ((m = openRe.exec(text)) !== null) {
      openMatches.push({
        start: m.index,
        contentStart: m.index + m[0].length,
        attrStr: m[1].trim(),
      });
    }

    if (openMatches.length === 0) {
      return { freeform: text.trim(), blocks: [] };
    }

    var blocks = [];
    var freeformParts = [];
    var cursor = 0;

    for (var i = 0; i < openMatches.length; i++) {
      var cur = openMatches[i];
      var nextStart = i + 1 < openMatches.length ? openMatches[i + 1].start : text.length;

      if (cur.start > cursor) {
        var before = text.slice(cursor, cur.start).trim();
        if (before) freeformParts.push(before);
      }

      closeRe.lastIndex = cur.contentStart;
      var closeMatch = closeRe.exec(text);
      var innerEnd;
      var blockEnd;

      if (closeMatch && closeMatch.index < nextStart) {
        innerEnd = closeMatch.index;
        blockEnd = closeMatch.index + closeMatch[0].length;
      } else {
        // Defensive fallback: unclosed block terminates cleanly before next block or EOF
        innerEnd = nextStart;
        blockEnd = nextStart;
      }

      var inner = text.slice(cur.contentStart, innerEnd).trim();
      var attrs = parseAttributes(cur.attrStr);
      var lines = inner.split(/\r?\n/);
      var headerLine = "";
      var bodyLines = lines;

      if (lines.length > 0 && (/^!!!\s+/.test(lines[0]) || /^\*\s+''/.test(lines[0]))) {
        headerLine = lines[0];
        bodyLines = lines.slice(1);
      }

      var body = bodyLines.join("\n").trim();
      var topics = extractWikiLinks(headerLine + "\n" + body);

      blocks.push({
        id: attrs.id || String(i + 1),
        time: attrs.time || "",
        type: attrs.type || "note",
        status: attrs.status || "inbox",
        target: attrs.target || "",
        headerLine: headerLine,
        body: body,
        topics: topics,
        raw: text.slice(cur.start, blockEnd),
        startIndex: cur.start,
        endIndex: blockEnd,
      });

      cursor = blockEnd;
    }

    if (cursor < text.length) {
      var tail = text.slice(cursor).trim();
      if (tail) freeformParts.push(tail);
    }

    return {
      freeform: freeformParts.join("\n\n"),
      blocks: blocks,
    };
  }

  function getNoteTypes(wiki) {
    if (!wiki) return DEFAULT_NOTE_TYPES.slice();
    var titles = wiki.filterTiddlers(
      "[all[shadows+tiddlers]tag[$:/tags/Journal/NoteType]!has[draft.of]nsort[list-order]]"
    );
    if (!titles || titles.length === 0) {
      return DEFAULT_NOTE_TYPES.slice();
    }
    var list = [];
    for (var i = 0; i < titles.length; i++) {
      var t = wiki.getTiddler(titles[i]);
      if (!t) continue;
      var id = (t.fields["note-type-id"] || titles[i].replace(/^.*\//, "")).trim().toLowerCase();
      if (!id) continue;
      list.push({
        id: id,
        caption: (t.fields.caption || id).trim(),
        shorthand: (t.fields["note-shorthand"] || "").trim().toLowerCase(),
        rollup: t.fields["note-rollup"] === "yes",
        openThread: t.fields["note-open-thread"] === "yes",
        order: parseInt(t.fields["list-order"], 10) || 100,
      });
    }
    return list.length > 0 ? list : DEFAULT_NOTE_TYPES.slice();
  }

  function findNoteType(wiki, typeId) {
    var types = getNoteTypes(wiki);
    var target = (typeId || "note").trim().toLowerCase();
    for (var i = 0; i < types.length; i++) {
      if (types[i].id === target) return types[i];
    }
    return { id: target || "note", caption: target ? target.charAt(0).toUpperCase() + target.slice(1) : "Note", shorthand: "", rollup: false, openThread: false, order: 999 };
  }

  function detectShorthand(rawText, noteTypes) {
    var text = (rawText || "").trim();
    if (!text) return { typeId: "", cleanedText: "" };
    var match = /^(\/[a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/.exec(text);
    if (!match) return { typeId: "", cleanedText: text };
    var prefix = match[1].toLowerCase();
    var rest = (match[2] || "").trim();
    for (var i = 0; i < noteTypes.length; i++) {
      if (noteTypes[i].shorthand && noteTypes[i].shorthand === prefix) {
        return { typeId: noteTypes[i].id, cleanedText: rest };
      }
    }
    return { typeId: "", cleanedText: text };
  }

  function serializeNoteBlock(opts) {
    var id = opts.id || dayjs().format("HHmmss");
    var time = opts.time || dayjs().format("HH:mm");
    var type = (opts.type || "note").trim().toLowerCase();
    var typeLabel = opts.typeLabel || (type.charAt(0).toUpperCase() + type.slice(1));
    var status = opts.status || "inbox";
    var target = (opts.target || "").trim();
    var body = (opts.body || "").trim();

    var attrParts = [
      "id=" + formatAttrValue(id),
      "time=" + formatAttrValue(time),
      "type=" + formatAttrValue(type),
      "status=" + formatAttrValue(status),
    ];
    if (target) {
      attrParts.push("target=" + formatAttrValue(target));
    }

    var openTag = "<!-- jnote:" + attrParts.join(" ") + " -->";
    var closeTag = "<!-- /jnote -->";

    if ((status === "promoted" || status === "filed") && target) {
      var verb = status === "promoted" ? "promoted to" : "filed to";
      return [
        openTag,
        "* ''" + time + "'' · " + typeLabel + " · " + verb + " [[" + target + "]]",
        closeTag,
      ].join("\n");
    }

    var topicList = Array.isArray(opts.topics) ? opts.topics.filter(Boolean) : [];
    var header = "!!! " + time + " · " + typeLabel;
    if (topicList.length > 0) {
      var topicLinks = topicList.map(function (t) {
        return "[[" + t + "]]";
      });
      header += " · " + topicLinks.join(" ");
    }

    return [openTag, header, "", body, closeTag].join("\n");
  }

  function resolveWriteTarget(wiki, dateTitle) {
    var drafts = wiki.filterTiddlers("[all[tiddlers]has[draft.of]]");
    for (var i = 0; i < drafts.length; i++) {
      var t = wiki.getTiddler(drafts[i]);
      if (t && t.fields["draft.of"] === dateTitle) {
        return { targetTitle: drafts[i], isDraft: true };
      }
    }
    return { targetTitle: dateTitle, isDraft: false };
  }

  function ensureDailyTiddler(wiki, dateTitle) {
    if (wiki.tiddlerExists(dateTitle)) return;
    var d = dayjs(dateTitle);
    if (!d.isValid()) d = dayjs();
    var weekTag = d.format("GGGG-[W]WW");
    var monthTag = d.format("YYYY-MM");
    var yearTag = d.format("YYYY");
    wiki.addTiddler(
      new $tw.Tiddler(wiki.getCreationFields(), {
        title: dateTitle,
        tags: ["Journal", "Daily", weekTag, monthTag, yearTag],
        "journal-date": d.format("YYYYMMDD120000000"),
        year: yearTag,
        month: monthTag,
        week: weekTag,
        text: "",
      })
    );
  }

  function generateUniqueId(existingText, baseId) {
    var parsed = parseNoteBlocks(existingText);
    var used = Object.create(null);
    for (var i = 0; i < parsed.blocks.length; i++) {
      used[parsed.blocks[i].id] = true;
    }
    if (!used[baseId]) return baseId;
    var n = 1;
    while (used[baseId + "-" + n]) {
      n++;
    }
    return baseId + "-" + n;
  }

  function appendNoteBlock(wiki, dateTitle, opts) {
    var targetDate = (dateTitle || dayjs().format("YYYY-MM-DD")).trim();
    var noteTypes = getNoteTypes(wiki);
    var detected = detectShorthand(opts.text || "", noteTypes);
    var body = detected.cleanedText;
    if (!body) return null;

    var chosenTypeId = detected.typeId || (opts.type || "note").trim().toLowerCase() || "note";
    var typeInfo = findNoteType(wiki, chosenTypeId);

    var resolution = resolveWriteTarget(wiki, targetDate);
    if (!resolution.isDraft) {
      ensureDailyTiddler(wiki, targetDate);
    }

    var targetTiddler = wiki.getTiddler(resolution.targetTitle);
    var existingText = targetTiddler ? (targetTiddler.fields.text || "").trim() : "";

    var now = dayjs();
    var id = generateUniqueId(existingText, opts.id || now.format("HHmmss"));
    var time = opts.time || now.format("HH:mm");

    var topics = Array.isArray(opts.topics) ? opts.topics.slice() : [];
    var blockText = serializeNoteBlock({
      id: id,
      time: time,
      type: typeInfo.id,
      typeLabel: typeInfo.caption,
      status: opts.status || "inbox",
      topics: topics,
      body: body,
    });

    var newText = existingText ? existingText + "\n\n" + blockText : blockText;
    wiki.setText(resolution.targetTitle, "text", undefined, newText);

    return {
      id: id,
      targetTitle: resolution.targetTitle,
      isDraft: resolution.isDraft,
      type: typeInfo.id,
    };
  }

  function updateNoteBlock(wiki, dateTitle, blockId, patch) {
    var resolution = resolveWriteTarget(wiki, dateTitle);
    var tiddler = wiki.getTiddler(resolution.targetTitle);
    if (!tiddler) return false;

    var text = tiddler.fields.text || "";
    var parsed = parseNoteBlocks(text);
    var targetBlock = null;
    for (var i = 0; i < parsed.blocks.length; i++) {
      if (parsed.blocks[i].id === blockId) {
        targetBlock = parsed.blocks[i];
        break;
      }
    }
    if (!targetBlock) return false;

    var nextTypeId = patch.type !== undefined ? patch.type : targetBlock.type;
    var typeInfo = findNoteType(wiki, nextTypeId);
    var nextBody = patch.body !== undefined ? patch.body : targetBlock.body;
    var nextStatus = patch.status !== undefined ? patch.status : targetBlock.status;
    var nextTarget = patch.target !== undefined ? patch.target : targetBlock.target;

    // Preserve explicit header topics unless caller provides a new topics list
    var headerTopics = extractWikiLinks(targetBlock.headerLine);
    var nextTopics = patch.topics !== undefined ? patch.topics : headerTopics;

    var replacement = serializeNoteBlock({
      id: targetBlock.id,
      time: targetBlock.time,
      type: typeInfo.id,
      typeLabel: typeInfo.caption,
      status: nextStatus,
      target: nextTarget,
      topics: nextTopics,
      body: nextBody,
    });

    var updatedText =
      text.slice(0, targetBlock.startIndex) +
      replacement +
      text.slice(targetBlock.endIndex);

    wiki.setText(resolution.targetTitle, "text", undefined, updatedText.trim());
    return true;
  }

  function deleteNoteBlock(wiki, dateTitle, blockId) {
    var resolution = resolveWriteTarget(wiki, dateTitle);
    var tiddler = wiki.getTiddler(resolution.targetTitle);
    if (!tiddler) return false;

    var text = tiddler.fields.text || "";
    var parsed = parseNoteBlocks(text);
    var targetBlock = null;
    for (var i = 0; i < parsed.blocks.length; i++) {
      if (parsed.blocks[i].id === blockId) {
        targetBlock = parsed.blocks[i];
        break;
      }
    }
    if (!targetBlock) return false;

    var before = text.slice(0, targetBlock.startIndex).trim();
    var after = text.slice(targetBlock.endIndex).trim();
    var updatedText = before && after ? before + "\n\n" + after : before || after;

    wiki.setText(resolution.targetTitle, "text", undefined, updatedText);
    return true;
  }

  function copyNoteToReflection(wiki, dateTitle, blockId, targetField) {
    var resolution = resolveWriteTarget(wiki, dateTitle);
    var tiddler = wiki.getTiddler(resolution.targetTitle);
    if (!tiddler) return false;

    var parsed = parseNoteBlocks(tiddler.fields.text || "");
    var targetBlock = null;
    for (var i = 0; i < parsed.blocks.length; i++) {
      if (parsed.blocks[i].id === blockId) {
        targetBlock = parsed.blocks[i];
        break;
      }
    }
    if (!targetBlock || !targetBlock.body) return false;

    var firstLine = targetBlock.body.split(/\r?\n/)[0].replace(/^\*+\s*/, "").trim();
    if (!firstLine) return false;

    var field = targetField || "wins-log";
    if (field === "highlight" || field === "lowlight") {
      wiki.setText(resolution.targetTitle, field, undefined, firstLine);
      return true;
    }

    var existing = (tiddler.fields[field] || "").trim();
    var bullet = "* " + firstLine;
    var updated = existing ? existing + "\n" + bullet : bullet;
    wiki.setText(resolution.targetTitle, field, undefined, updated);
    return true;
  }

  function findBlockById(wiki, dateTitle, blockId) {
    var resolution = resolveWriteTarget(wiki, dateTitle);
    var tiddler = wiki.getTiddler(resolution.targetTitle);
    if (!tiddler) return null;
    var parsed = parseNoteBlocks(tiddler.fields.text || "");
    for (var i = 0; i < parsed.blocks.length; i++) {
      if (parsed.blocks[i].id === blockId) {
        return { block: parsed.blocks[i], resolution: resolution };
      }
    }
    return null;
  }

  function promoteNoteBlock(wiki, dateTitle, blockId, opts) {
    var found = findBlockById(wiki, dateTitle, blockId);
    if (!found) return null;
    var block = found.block;
    var options = opts || {};

    var firstLine = (block.body || "")
      .split(/\r?\n/)[0]
      .replace(/^[\*#!>\s]+/, "")
      .trim()
      .slice(0, 72);
    var requestedTitle = (options.targetTitle || firstLine || dateTitle + " Note").trim();
    var finalTitle = wiki.tiddlerExists(requestedTitle)
      ? wiki.generateNewTitle(requestedTitle)
      : requestedTitle;

    var tags = Array.isArray(options.tags)
      ? options.tags.filter(Boolean)
      : block.topics.slice();

    var d = dayjs(dateTitle);
    var datePart = d.isValid() ? d.format("YYYYMMDD") : dayjs().format("YYYYMMDD");
    var timePart = block.time ? block.time.replace(":", "") + "00000" : "120000000";

    wiki.addTiddler(
      new $tw.Tiddler(wiki.getCreationFields(), {
        title: finalTitle,
        tags: tags,
        "source-journal": dateTitle,
        "journal-date": datePart + timePart,
        "note-type": block.type || "note",
        text: block.body || "",
      })
    );

    updateNoteBlock(wiki, dateTitle, blockId, {
      status: "promoted",
      target: finalTitle,
    });

    return finalTitle;
  }

  function fileNoteBlock(wiki, dateTitle, blockId, targetTitle) {
    var dest = (targetTitle || "").trim();
    if (!dest) return false;
    var found = findBlockById(wiki, dateTitle, blockId);
    if (!found) return false;
    var block = found.block;
    var typeInfo = findNoteType(wiki, block.type);

    var existingTiddler = wiki.getTiddler(dest);
    var existingText = existingTiddler ? (existingTiddler.fields.text || "").trim() : "";
    var header = "!!! [[" + dateTitle + "]]" + (block.time ? " " + block.time : "") + " · " + typeInfo.caption;
    var appended = header + "\n\n" + (block.body || "").trim();
    var nextText = existingText ? existingText + "\n\n" + appended : appended;

    if (existingTiddler) {
      wiki.setText(dest, "text", undefined, nextText);
    } else {
      wiki.addTiddler(
        new $tw.Tiddler(wiki.getCreationFields(), {
          title: dest,
          text: nextText,
        })
      );
    }

    updateNoteBlock(wiki, dateTitle, blockId, {
      status: "filed",
      target: dest,
    });
    return true;
  }

  function assignTopicToBlock(wiki, dateTitle, blockId, topicTitle) {
    var topic = (topicTitle || "").trim();
    if (!topic) return false;
    var found = findBlockById(wiki, dateTitle, blockId);
    if (!found) return false;
    var headerTopics = extractWikiLinks(found.block.headerLine);
    if (headerTopics.indexOf(topic) === -1) {
      headerTopics.push(topic);
    }
    return updateNoteBlock(wiki, dateTitle, blockId, { topics: headerTopics });
  }

  function promoteNoteToTask(wiki, dateTitle, blockId) {
    var found = findBlockById(wiki, dateTitle, blockId);
    if (!found) return null;
    var block = found.block;
    var tags = ["todo"];
    for (var i = 0; i < block.topics.length; i++) {
      if (tags.indexOf(block.topics[i]) === -1) {
        tags.push(block.topics[i]);
      }
    }
    return promoteNoteBlock(wiki, dateTitle, blockId, { tags: tags });
  }

  function isProjectifyHookEnabled(wiki) {
    if (!wiki) return false;
    var hasProjectify =
      wiki.tiddlerExists("$:/plugins/nico/projectify") ||
      wiki.tiddlerExists("$:/plugins/mblackman/projectify");
    if (!hasProjectify) return false;
    var setting = (
      wiki.getTiddlerText("$:/config/Journal/EnableProjectifyHook", "yes") ||
      "yes"
    ).trim();
    return setting !== "no";
  }

  exports.DEFAULT_NOTE_TYPES = DEFAULT_NOTE_TYPES;
  exports.parseAttributes = parseAttributes;
  exports.extractWikiLinks = extractWikiLinks;
  exports.parseNoteBlocks = parseNoteBlocks;
  exports.getNoteTypes = getNoteTypes;
  exports.findNoteType = findNoteType;
  exports.detectShorthand = detectShorthand;
  exports.serializeNoteBlock = serializeNoteBlock;
  exports.resolveWriteTarget = resolveWriteTarget;
  exports.ensureDailyTiddler = ensureDailyTiddler;
  exports.appendNoteBlock = appendNoteBlock;
  exports.updateNoteBlock = updateNoteBlock;
  exports.deleteNoteBlock = deleteNoteBlock;
  exports.copyNoteToReflection = copyNoteToReflection;
  exports.findBlockById = findBlockById;
  exports.promoteNoteBlock = promoteNoteBlock;
  exports.promoteNoteToTask = promoteNoteToTask;
  exports.isProjectifyHookEnabled = isProjectifyHookEnabled;
  exports.fileNoteBlock = fileNoteBlock;
  exports.assignTopicToBlock = assignTopicToBlock;
})();
