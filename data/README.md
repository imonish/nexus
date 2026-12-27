# data/

Small, versioned data files:

- `eval/assistant.json`: 162 test commands with the tool calls and words they should cause. Run them
  with `scripts\evaluate\eval_assistant.py`; results are in [docs/results/evaluation.md](../docs/results/evaluation.md).
- `nutrition_in.csv`: 101 Indian foods, each with a low and a high value for one usual serving. **These are approximate
  values from general knowledge, checked roughly against public figures.** They are not copied from an official table
  such as IFCT, and they are not for medical use.
- `eval/receipts/`: 20 made-up receipts and their right answers. Score them with `scripts\evaluate\eval_receipts.py`.
- `eval/meals/`: `sources.json` lists 20 free meal photos on Wikimedia Commons, with page and licence, and `answers.json`
  says what is on them. The photos are not in git: `scripts\evaluate\get_meal_photos.py --contact <your email>` downloads them.
  Then `scripts\evaluate\eval_meals.py` scores the meal reader.
- `photos/` and `chroma/` (not in git): the basket's photos and the search index of the notes. The index can be
  deleted; the next search builds it again.

The runtime SQLite database (`nexus.db`) and these two folders live here, but they are gitignored: personal data never goes into git.
