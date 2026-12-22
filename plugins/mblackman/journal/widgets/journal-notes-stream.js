/*\
title: $:/plugins/mblackman/journal/widgets/journal-notes-stream.js
type: application/javascript
module-type: widget

Renders structured Tier 1 daily note blocks from a journal tiddler as interactive
cards with type filter chips, Newest/Oldest sort toggle, per-note inline editing,
reflection-bridge actions (-> Win / -> Challenge), and seamless legacy prose fallback.
\*/

(function () {
  "use strict";

  var Widget = require("$:/core/modules/widgets/widget.js").widget;
  var noteBlocks = require("$:/plugins/mblackman/journal/utils/note-blocks.js");

  function el(tag, className, children, extraAttrs) {
    var attributes = {};
    if (className) {
      attributes["class"] = { type: "string", value: className };
    }
    if (extraAttrs) {
      for (var k in extraAttrs) {
        if (Object.prototype.hasOwnProperty.call(extraAttrs, k)) {
          attributes[k] = { type: "string", value: String(extraAttrs[k]) };
        }
      }
    }
    return {
      type: "element",
      tag: tag,
      attributes: attributes,
      children: children || [],
    };
  }

  function txt(value) {
    return { type: "text", text: String(value || "") };
  }

  function actionSet(tiddler, field, value) {
    return {
      type: "action-setfield",
      attributes: {
        $tiddler: { type: "string", value: tiddler },
        $field: { type: "string", value: field },
        $value: { type: "string", value: value },
      },
    };
  }

  function actionDelete(tiddler) {
    return {
      type: "action-deletetiddler",
      attributes: {
        $tiddler: { type: "string", value: tiddler },
      },
    };
  }

  function JournalNotesStreamWidget(parseTreeNode, options) {
    this.initialise(parseTreeNode, options);
  }

  JournalNotesStreamWidget.prototype = new Widget();

  JournalNotesStreamWidget.prototype.render = function (parent, nextSibling) {
    var self = this;
    this.parentDomNode = parent;
    this.computeAttributes();
    this.execute();
    this.renderChildren(parent, nextSibling);
    this.children.forEach(function (child) {
      self.domNodes.push.apply(self.domNodes, child.domNodes);
    });
  };

  JournalNotesStreamWidget.prototype.execute = function () {
    this.targetTiddler =
      this.getAttribute("tiddler") || this.getVariable("currentTiddler") || "";
    this.compact = this.getAttribute("compact") === "yes";
    this.topicFilter = (this.getAttribute("topic") || "").trim();
    this.filterMode = (this.getAttribute("filterMode") || "all").trim().toLowerCase();

    this.filterStateTitle = "$:/state/journal/notes-filter/" + this.targetTiddler;
    this.orderStateTitle = "$:/state/journal/notes-order";
    this.editStatePrefix = "$:/state/journal/note-edit/" + this.targetTiddler + "/";

    var tiddler = this.wiki.getTiddler(this.targetTiddler);
    var rawText = tiddler ? tiddler.fields.text || "" : "";
    var parsed = noteBlocks.parseNoteBlocks(rawText);
    var noteTypes = noteBlocks.getNoteTypes(this.wiki);
    var typeMap = Object.create(null);
    for (var t = 0; t < noteTypes.length; t++) {
      typeMap[noteTypes[t].id] = noteTypes[t];
    }

    var blocks = parsed.blocks.slice();
    if (this.topicFilter) {
      var topicTarget = this.topicFilter;
      blocks = blocks.filter(function (b) {
        return b.topics.indexOf(topicTarget) !== -1;
      });
    }
    if (this.filterMode === "rollup") {
      blocks = blocks.filter(function (b) {
        var ti = typeMap[b.type] || { rollup: false };
        return (
          ti.rollup === true &&
          b.status !== "archived" &&
          b.status !== "promoted" &&
          b.status !== "filed"
        );
      });
    } else if (this.filterMode === "open") {
      blocks = blocks.filter(function (b) {
        var ti = typeMap[b.type] || { openThread: false };
        return b.status === "inbox" && ti.openThread === true;
      });
    } else if (this.filterMode === "unlinked") {
      blocks = blocks.filter(function (b) {
        return b.status === "inbox" && b.topics.length === 0;
      });
    } else if (this.filterMode === "triage") {
      blocks = blocks.filter(function (b) {
        var ti = typeMap[b.type] || { openThread: false };
        return (
          b.status === "inbox" &&
          (b.topics.length === 0 || ti.openThread === true)
        );
      });
    }

    var activeTypeFilter = (
      this.wiki.getTiddlerText(this.filterStateTitle, "") || ""
    ).trim();
    var sortOrder = (
      this.wiki.getTiddlerText(this.orderStateTitle, "newest") || "newest"
    ).trim();

    var rootChildren = [];

    if (blocks.length > 0) {
      var isTriageBlock = function (b) {
        var ti = typeMap[b.type] || { openThread: false };
        return b.status === "inbox" && (b.topics.length === 0 || ti.openThread === true);
      };
      var triageCount = 0;
      for (var tc = 0; tc < blocks.length; tc++) {
        if (isTriageBlock(blocks[tc])) triageCount++;
      }

      var effectiveFilter =
        activeTypeFilter === "__triage__" && triageCount === 0
          ? ""
          : activeTypeFilter;

      if (!this.compact) {
        rootChildren.push(
          this.buildToolbar(blocks, typeMap, effectiveFilter, sortOrder, triageCount)
        );
      }

      var visibleBlocks;
      if (effectiveFilter === "__triage__") {
        visibleBlocks = blocks.filter(isTriageBlock);
      } else if (effectiveFilter) {
        visibleBlocks = blocks.filter(function (b) {
          return b.type === effectiveFilter;
        });
      } else {
        visibleBlocks = blocks.slice();
      }

      if (sortOrder !== "oldest") {
        visibleBlocks.reverse();
      }

      var cards = [];
      for (var i = 0; i < visibleBlocks.length; i++) {
        cards.push(this.buildNoteCard(visibleBlocks[i], noteTypes, typeMap));
      }

      rootChildren.push(el("div", "journal-notes-list", cards));
    }

    if (parsed.freeform && !this.topicFilter && this.filterMode === "all") {
      var freeformTree = this.wiki.parseText(
        "text/vnd.tiddlywiki",
        parsed.freeform,
        { parseAsInline: false }
      ).tree;
      rootChildren.push(el("div", "journal-notes-freeform", freeformTree));
    }

    var wrapperClass = this.compact
      ? "journal-notes-stream journal-notes-stream-compact"
      : "journal-notes-stream";
    this.makeChildWidgets(
      rootChildren.length > 0 ? [el("div", wrapperClass, rootChildren)] : []
    );
  };

  JournalNotesStreamWidget.prototype.buildToolbar = function (
    blocks,
    typeMap,
    activeTypeFilter,
    sortOrder,
    triageCount
  ) {
    var counts = Object.create(null);
    var presentTypes = [];
    for (var i = 0; i < blocks.length; i++) {
      var tid = blocks[i].type || "note";
      if (!counts[tid]) {
        counts[tid] = 0;
        presentTypes.push(tid);
      }
      counts[tid]++;
    }

    var chipNodes = [];
    chipNodes.push({
      type: "button",
      attributes: {
        class: {
          type: "string",
          value:
            "tc-btn-invisible journal-chip" +
            (!activeTypeFilter ? " journal-chip-active" : ""),
        },
      },
      children: [
        actionSet(this.filterStateTitle, "text", ""),
        txt("All (" + blocks.length + ")"),
      ],
    });

    if (this.filterMode === "all" && triageCount > 0) {
      chipNodes.push({
        type: "button",
        attributes: {
          class: {
            type: "string",
            value:
              "tc-btn-invisible journal-chip journal-chip-warn" +
              (activeTypeFilter === "__triage__" ? " journal-chip-active" : ""),
          },
          tooltip: {
            type: "string",
            value: "Show unlinked inbox notes and unresolved questions",
          },
        },
        children: [
          actionSet(this.filterStateTitle, "text", "__triage__"),
          txt("Needs Triage (" + triageCount + ")"),
        ],
      });
    }

    for (var j = 0; j < presentTypes.length; j++) {
      var typeId = presentTypes[j];
      var label = typeMap[typeId] ? typeMap[typeId].caption : typeId;
      chipNodes.push({
        type: "button",
        attributes: {
          class: {
            type: "string",
            value:
              "tc-btn-invisible journal-chip" +
              (activeTypeFilter === typeId ? " journal-chip-active" : ""),
          },
        },
        children: [
          actionSet(this.filterStateTitle, "text", typeId),
          txt(label + " (" + counts[typeId] + ")"),
        ],
      });
    }

    var nextOrder = sortOrder === "oldest" ? "newest" : "oldest";
    var orderLabel = sortOrder === "oldest" ? "Oldest first" : "Newest first";

    var orderBtn = {
      type: "button",
      attributes: {
        class: {
          type: "string",
          value: "tc-btn-invisible journal-btn journal-btn-sm journal-order-btn",
        },
        tooltip: { type: "string", value: "Toggle chronological sort order" },
      },
      children: [actionSet(this.orderStateTitle, "text", nextOrder), txt(orderLabel)],
    };

    return el("div", "journal-notes-toolbar", [
      el("div", "journal-chip-row", chipNodes),
      orderBtn,
    ]);
  };

  JournalNotesStreamWidget.prototype.buildNoteCard = function (
    block,
    noteTypes,
    typeMap
  ) {
    var typeInfo = typeMap[block.type] || {
      id: block.type,
      caption: block.type.charAt(0).toUpperCase() + block.type.slice(1),
    };
    var editStateTitle = this.editStatePrefix + block.id;
    var editTextTitle =
      "$:/temp/journal/note-edit-text/" + this.targetTiddler + "/" + block.id;
    var editTypeTitle =
      "$:/temp/journal/note-edit-type/" + this.targetTiddler + "/" + block.id;
    var isEditing = this.wiki.getTiddlerText(editStateTitle, "") === "yes";

    var metaChildren = [];
    if (block.time) {
      metaChildren.push(el("span", "journal-note-time", [txt(block.time)]));
    }
    metaChildren.push(
      el(
        "span",
        "journal-note-type-pill journal-note-type-" + typeInfo.id,
        [txt(typeInfo.caption)]
      )
    );

    if (block.status && block.status !== "inbox") {
      metaChildren.push(
        el(
          "span",
          "journal-note-status-pill journal-note-status-" + block.status,
          [txt(block.status)]
        )
      );
    }

    if (
      block.status !== "promoted" &&
      block.status !== "filed" &&
      block.topics.length > 0
    ) {
      for (var i = 0; i < block.topics.length; i++) {
        metaChildren.push({
          type: "link",
          attributes: {
            to: { type: "string", value: block.topics[i] },
            class: { type: "string", value: "journal-note-topic-pill" },
          },
          children: [txt(block.topics[i])],
        });
      }
    }

    var cardChildren = [el("div", "journal-note-card-header", metaChildren)];

    if (isEditing) {
      var selectOptions = noteTypes.map(function (nt) {
        return el("option", null, [txt(nt.caption)], { value: nt.id });
      });

      cardChildren.push(
        el("div", "journal-note-editor", [
          el("div", "journal-note-editor-top", [
            {
              type: "select",
              attributes: {
                tiddler: { type: "string", value: editTypeTitle },
                default: { type: "string", value: block.type },
                class: { type: "string", value: "journal-input journal-note-type-select" },
              },
              children: selectOptions,
            },
          ]),
          {
            type: "edit-text",
            attributes: {
              tiddler: { type: "string", value: editTextTitle },
              tag: { type: "string", value: "textarea" },
              class: { type: "string", value: "tc-edit-texteditor journal-input journal-note-textarea" },
              default: { type: "string", value: block.body },
            },
          },
          el("div", "journal-note-editor-actions", [
            {
              type: "button",
              attributes: {
                class: { type: "string", value: "tc-btn-invisible journal-btn journal-btn-primary journal-btn-sm" },
              },
              children: [
                {
                  type: "action-journal-note",
                  attributes: {
                    action: { type: "string", value: "update" },
                    date: { type: "string", value: this.targetTiddler },
                    id: { type: "string", value: block.id },
                    tempTiddler: { type: "string", value: editTextTitle },
                    type: {
                      type: "filtered",
                      filter:
                        "[[" +
                        editTypeTitle +
                        "]get[text]else[" +
                        block.type +
                        "]]",
                    },
                  },
                },
                actionDelete(editStateTitle),
                actionDelete(editTextTitle),
                actionDelete(editTypeTitle),
                txt("Save"),
              ],
            },
            {
              type: "button",
              attributes: {
                class: { type: "string", value: "tc-btn-invisible journal-btn journal-btn-sm" },
              },
              children: [
                actionDelete(editStateTitle),
                actionDelete(editTextTitle),
                actionDelete(editTypeTitle),
                txt("Cancel"),
              ],
            },
          ]),
        ])
      );
    } else {
      var renderSource =
        block.status === "promoted" || block.status === "filed"
          ? block.headerLine || block.body
          : block.body;
      var bodyTree = this.wiki.parseText("text/vnd.tiddlywiki", renderSource, {
        parseAsInline: false,
      }).tree;
      cardChildren.push(el("div", "journal-note-card-body", bodyTree));

      if (!this.compact && block.status !== "promoted" && block.status !== "filed") {
        var firstLine = (block.body || "")
          .split(/\r?\n/)[0]
          .replace(/^[\*#!>\s]+/, "")
          .trim()
          .slice(0, 72);
        var topicListStr = $tw.utils.stringifyList(block.topics || []);
        var actionButtons = [
            {
              type: "button",
              attributes: {
                class: { type: "string", value: "tc-btn-invisible journal-note-action-btn" },
                tooltip: { type: "string", value: "Edit this note" },
              },
              children: [
                actionSet(editTextTitle, "text", block.body),
                actionSet(editTypeTitle, "text", block.type),
                actionSet(editStateTitle, "text", "yes"),
                txt("Edit"),
              ],
            },
            {
              type: "button",
              attributes: {
                class: { type: "string", value: "tc-btn-invisible journal-note-action-btn" },
                tooltip: { type: "string", value: "Promote to a standalone evergreen tiddler" },
              },
              children: [
                actionSet("$:/state/journal/promote-modal", "mode", "promote"),
                actionSet("$:/state/journal/promote-modal", "source-date", this.targetTiddler),
                actionSet("$:/state/journal/promote-modal", "block-id", block.id),
                actionSet("$:/temp/journal/promote-title", "text", firstLine),
                actionSet("$:/temp/journal/promote-tags", "text", topicListStr),
                actionSet("$:/state/journal/promote-modal", "open", "yes"),
                txt("Promote"),
              ],
            },
            {
              type: "button",
              attributes: {
                class: { type: "string", value: "tc-btn-invisible journal-note-action-btn" },
                tooltip: { type: "string", value: "File this dated note into an existing topic tiddler" },
              },
              children: [
                actionSet("$:/state/journal/promote-modal", "mode", "file"),
                actionSet("$:/state/journal/promote-modal", "source-date", this.targetTiddler),
                actionSet("$:/state/journal/promote-modal", "block-id", block.id),
                actionSet("$:/temp/journal/promote-title", "text", (block.topics && block.topics[0]) || ""),
                actionSet("$:/state/journal/promote-modal", "open", "yes"),
                txt("File"),
              ],
            },
            {
              type: "button",
              attributes: {
                class: { type: "string", value: "tc-btn-invisible journal-note-action-btn" },
                tooltip: { type: "string", value: "Copy summary to Detailed Wins" },
              },
              children: [
                {
                  type: "action-journal-note",
                  attributes: {
                    action: { type: "string", value: "to-reflection" },
                    date: { type: "string", value: this.targetTiddler },
                    id: { type: "string", value: block.id },
                    targetField: { type: "string", value: "wins-log" },
                  },
                },
                txt("-> Win"),
              ],
            },
            {
              type: "button",
              attributes: {
                class: { type: "string", value: "tc-btn-invisible journal-note-action-btn" },
                tooltip: { type: "string", value: "Copy summary to Detailed Challenges" },
              },
              children: [
                {
                  type: "action-journal-note",
                  attributes: {
                    action: { type: "string", value: "to-reflection" },
                    date: { type: "string", value: this.targetTiddler },
                    id: { type: "string", value: block.id },
                    targetField: { type: "string", value: "challenges-log" },
                  },
                },
                txt("-> Challenge"),
              ],
            },
        ];

        if (noteBlocks.isProjectifyHookEnabled(this.wiki)) {
          actionButtons.push({
            type: "button",
            attributes: {
              class: { type: "string", value: "tc-btn-invisible journal-note-action-btn" },
              tooltip: { type: "string", value: "Promote note to a Projectify todo task" },
            },
            children: [
              {
                type: "action-journal-note",
                attributes: {
                  action: { type: "string", value: "promote-task" },
                  date: { type: "string", value: this.targetTiddler },
                  id: { type: "string", value: block.id },
                },
              },
              txt("-> Task"),
            ],
          });
        }

        if (block.status === "inbox") {
          actionButtons.push({
            type: "button",
            attributes: {
              class: { type: "string", value: "tc-btn-invisible journal-note-action-btn" },
              tooltip: { type: "string", value: typeInfo.openThread ? "Mark thread resolved" : "Mark triaged / archive from inbox" },
            },
            children: [
              {
                type: "action-journal-note",
                attributes: {
                  action: { type: "string", value: "set-status" },
                  date: { type: "string", value: this.targetTiddler },
                  id: { type: "string", value: block.id },
                  status: { type: "string", value: typeInfo.openThread ? "resolved" : "archived" },
                },
              },
              txt(typeInfo.openThread ? "Resolve" : "Archive"),
            ],
          });
        }

        actionButtons.push({
          type: "button",
          attributes: {
            class: { type: "string", value: "tc-btn-invisible journal-note-action-btn journal-note-action-danger" },
            tooltip: { type: "string", value: "Delete this note" },
          },
          children: [
            {
              type: "action-journal-note",
              attributes: {
                action: { type: "string", value: "delete" },
                date: { type: "string", value: this.targetTiddler },
                id: { type: "string", value: block.id },
              },
            },
            txt("Delete"),
          ],
        });

        cardChildren.push(el("div", "journal-note-actions", actionButtons));
      }
    }

    return el("div", "journal-note-card", cardChildren, {
      "data-note-id": block.id,
      "data-note-type": block.type,
      "data-note-status": block.status,
    });
  };

  JournalNotesStreamWidget.prototype.refresh = function (changedTiddlers) {
    var changedAttributes = this.computeAttributes();
    var needsRefresh = Object.keys(changedAttributes).length > 0;

    if (!needsRefresh && changedTiddlers) {
      if (
        changedTiddlers[this.targetTiddler] ||
        changedTiddlers[this.filterStateTitle] ||
        changedTiddlers[this.orderStateTitle] ||
        changedTiddlers["$:/config/Journal/EnableProjectifyHook"] ||
        changedTiddlers["$:/plugins/nico/projectify"] ||
        changedTiddlers["$:/plugins/mblackman/projectify"]
      ) {
        needsRefresh = true;
      } else {
        for (var title in changedTiddlers) {
          if (
            title.indexOf(this.editStatePrefix) === 0 ||
            title.indexOf("$:/config/Journal/NoteType/") === 0
          ) {
            needsRefresh = true;
            break;
          }
        }
      }
    }

    if (needsRefresh) {
      this.refreshSelf();
      return true;
    }
    return this.refreshChildren(changedTiddlers);
  };

  exports["journal-notes-stream"] = JournalNotesStreamWidget;
})();
