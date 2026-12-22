# data/

Small, versioned data files:

- `eval/assistant.json`: 126 test commands with the tool calls and words they should cause. Run them
  with `scripts\eval_assistant.py`; results are in [docs/evaluation.md](../docs/evaluation.md).
- Later: the nutrition table for the meal tracker, and test sets for receipts and notes.

The runtime SQLite database (`nexus.db`) and later the ChromaDB store also live here, but they are
gitignored: personal data never goes into git.
