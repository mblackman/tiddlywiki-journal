/*\
title: $:/plugins/mblackman/journal/filters/journal-notes.js
type: application/javascript
module-type: filteroperator

Filter operator [journal-notes:<mode>[operand]] for querying structured Tier 1
note blocks stored inside daily journal tiddlers.

Modes:
- ids (default): returns "<tiddlerTitle>::<blockId>" for all blocks
- type: returns blocks matching operand note type (e.g., [journal-notes:type[decision]])
- topic: returns blocks whose inline WikiLinks include operand topic title
- unlinked: returns inbox blocks with zero inline WikiLink topics
- open: returns inbox blocks whose note type has note-open-thread=yes (e.g., question)
- rollup: returns non-archived blocks whose note type has note-rollup=yes
- count: returns block count string for each input tiddler
\*/

(function () {
  "use strict";

  var noteBlocks = require("$:/plugins/mblackman/journal/utils/note-blocks.js");

  exports["journal-notes"] = function (source, operator, options) {
    var results = [];
    var wiki = options && options.wiki;
    var mode = (operator.suffix || "ids").trim().toLowerCase();
    var operand = (operator.operand || "").trim();

    var typeMap = Object.create(null);
    var types = noteBlocks.getNoteTypes(wiki);
    for (var t = 0; t < types.length; t++) {
      typeMap[types[t].id] = types[t];
    }

    source(function (tiddler, title) {
      if (!tiddler && wiki) {
        tiddler = wiki.getTiddler(title);
      }
      if (!tiddler) return;

      var parsed = noteBlocks.parseNoteBlocks(tiddler.fields.text || "");
      var blocks = parsed.blocks;

      if (mode === "count") {
        results.push(String(blocks.length));
        return;
      }

      for (var i = 0; i < blocks.length; i++) {
        var b = blocks[i];
        var typeInfo = typeMap[b.type] || { rollup: false, openThread: false };
        var include = false;

        if (mode === "ids") {
          include = true;
        } else if (mode === "type") {
          include = b.type === operand.toLowerCase();
        } else if (mode === "topic") {
          include = operand !== "" && b.topics.indexOf(operand) !== -1;
        } else if (mode === "unlinked") {
          include = b.status === "inbox" && b.topics.length === 0;
        } else if (mode === "open") {
          include = b.status === "inbox" && typeInfo.openThread === true;
        } else if (mode === "rollup") {
          include =
            b.status !== "archived" &&
            b.status !== "promoted" &&
            b.status !== "filed" &&
            typeInfo.rollup === true;
        }

        if (include) {
          results.push(title + "::" + b.id);
        }
      }
    });

    return results;
  };
})();
