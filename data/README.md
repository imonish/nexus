# data/

Small, versioned data files:

- `eval/assistant.json`: 142 test commands with the tool calls and words they should cause. Run them
  with `scripts\eval_assistant.py`; results are in [docs/evaluation.md](../docs/evaluation.md).
- Later: the nutrition table for the meal tracker, and test sets for receipts and notes.
- `photos/` and `chroma/` (not in git): the basket's photos and the search index of the notes. The index can be
  deleted; the next search builds it again.

The runtime SQLite database (`nexus.db`) and these two folders live here, but they are gitignored: personal data never goes into git.
