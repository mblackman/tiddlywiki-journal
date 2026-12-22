/*\
title: $:/plugins/mblackman/journal/widgets/action-journal-note.js
type: application/javascript
module-type: widget

Action widget <$action-journal-note /> for structured daily note CRUD and
reflection-bridge operations (append, update, delete, to-reflection).
\*/

(function () {
  "use strict";

  var Widget = require("$:/core/modules/widgets/widget.js").widget;
  var noteBlocks = require("$:/plugins/mblackman/journal/utils/note-blocks.js");

  function ActionJournalNoteWidget(parseTreeNode, options) {
    this.initialise(parseTreeNode, options);
  }

  ActionJournalNoteWidget.prototype = new Widget();

  ActionJournalNoteWidget.prototype.render = function () {
    this.computeAttributes();
    this.execute();
  };

  ActionJournalNoteWidget.prototype.execute = function () {
    this.actionMode = this.getAttribute("action", "append");
    this.targetDate = this.getAttribute("date", "");
    this.blockId = this.getAttribute("id", "");
    this.noteText = this.getAttribute("text", "");
    this.tempTiddler = this.getAttribute("tempTiddler", "");
    this.noteType = this.getAttribute("type", "");
    this.noteStatus = this.getAttribute("status", "");
    this.noteTopics = this.getAttribute("topics", "");
    this.topicsTiddler = this.getAttribute("topicsTiddler", "");
    this.targetField = this.getAttribute("targetField", "wins-log");
    this.targetTitle = this.getAttribute("targetTitle", "");
    this.targetTitleTiddler = this.getAttribute("targetTitleTiddler", "");
    this.tagsAttr = this.getAttribute("tags", "");
    this.tagsTiddler = this.getAttribute("tagsTiddler", "");
    this.topicAttr = this.getAttribute("topic", "");
    this.noticeTiddler = this.getAttribute(
      "noticeTiddler",
      "$:/temp/journal/last-capture-notice"
    );
  };

  ActionJournalNoteWidget.prototype.refresh = function (changedTiddlers) {
    var changedAttributes = this.computeAttributes();
    if (Object.keys(changedAttributes).length > 0) {
      this.refreshSelf();
      return true;
    }
    return this.refreshChildren(changedTiddlers);
  };

  ActionJournalNoteWidget.prototype.invokeAction = function () {
    this.computeAttributes();
    this.execute();

    var dateTitle = this.targetDate || this.getVariable("currentTiddler");
    var mode = (this.actionMode || "append").trim().toLowerCase();

    if (mode === "append") {
      var rawText = this.tempTiddler
        ? this.wiki.getTiddlerText(this.tempTiddler, "")
        : this.noteText;

      var rawTopics = this.topicsTiddler
        ? this.wiki.getTiddlerText(this.topicsTiddler, "")
        : this.noteTopics;
      var topicList = rawTopics ? $tw.utils.parseStringArray(rawTopics) || [] : [];

      var result = noteBlocks.appendNoteBlock(this.wiki, dateTitle, {
        text: rawText,
        type: this.noteType || "note",
        topics: topicList,
      });

      if (result) {
        if (this.tempTiddler) {
          this.wiki.setText(this.tempTiddler, "text", undefined, "");
        }
        if (this.noticeTiddler) {
          this.wiki.setText(
            this.noticeTiddler,
            "text",
            undefined,
            result.isDraft ? "Saved to active draft" : ""
          );
        }
      }
      return true;
    }

    if (mode === "update" && this.blockId) {
      var patch = {};
      if (this.tempTiddler) {
        patch.body = this.wiki.getTiddlerText(this.tempTiddler, "");
      } else if (this.hasAttribute("text")) {
        patch.body = this.noteText;
      }
      if (this.noteType) patch.type = this.noteType;
      if (this.noteStatus) patch.status = this.noteStatus;
      if (this.hasAttribute("topics")) {
        patch.topics = $tw.utils.parseStringArray(this.noteTopics) || [];
      }
      noteBlocks.updateNoteBlock(this.wiki, dateTitle, this.blockId, patch);
      return true;
    }

    if (mode === "delete" && this.blockId) {
      noteBlocks.deleteNoteBlock(this.wiki, dateTitle, this.blockId);
      return true;
    }

    if (mode === "to-reflection" && this.blockId) {
      noteBlocks.copyNoteToReflection(
        this.wiki,
        dateTitle,
        this.blockId,
        this.targetField
      );
      return true;
    }

    if (mode === "promote" && this.blockId) {
      var destTitle = this.targetTitleTiddler
        ? this.wiki.getTiddlerText(this.targetTitleTiddler, "")
        : this.targetTitle;
      var rawTags = this.tagsTiddler
        ? this.wiki.getTiddlerText(this.tagsTiddler, "")
        : this.tagsAttr;
      var tagList = rawTags ? $tw.utils.parseStringArray(rawTags) || [] : undefined;
      noteBlocks.promoteNoteBlock(this.wiki, dateTitle, this.blockId, {
        targetTitle: destTitle,
        tags: tagList,
      });
      return true;
    }

    if (mode === "promote-task" && this.blockId) {
      noteBlocks.promoteNoteToTask(this.wiki, dateTitle, this.blockId);
      return true;
    }

    if (mode === "file" && this.blockId) {
      var fileTarget = this.targetTitleTiddler
        ? this.wiki.getTiddlerText(this.targetTitleTiddler, "")
        : this.targetTitle;
      noteBlocks.fileNoteBlock(this.wiki, dateTitle, this.blockId, fileTarget);
      return true;
    }

    if (mode === "assign-topic" && this.blockId) {
      noteBlocks.assignTopicToBlock(
        this.wiki,
        dateTitle,
        this.blockId,
        this.topicAttr
      );
      return true;
    }

    if (mode === "set-status" && this.blockId && this.noteStatus) {
      noteBlocks.updateNoteBlock(this.wiki, dateTitle, this.blockId, {
        status: this.noteStatus,
      });
      return true;
    }

    return true;
  };

  exports["action-journal-note"] = ActionJournalNoteWidget;
})();
