# Evaluation: how good is the assistant?

Measured on 2026-12-22 and 23 on the Legion (RTX 3060 Laptop, 6 GB) with `qwen2.5:3b` (NX-804, NX-1001 to
NX-1003, NX-1103, NX-1305, NX-1401, NX-1403, NX-1404, and Day 15).

| Question | Answer |
|---|---|
| Does it pick the right tool and say the right thing? | **162 of 162** test questions, after the fixes below |
| And on questions it had never seen? | **22 of 24** on the first try (92%). *This is the honest number* |
| How fast does it think? | **0.30 s** in the middle, 1.2 s at worst |
| How long does a spoken question take? | **3.3 s** in the middle, 4.4 s at worst, from sound to spoken answer |
| Does note search find the right note? | **12 of 12** questions, the right note first |
| Does it read receipts correctly? | **77 of 80** fields (96%), on 20 receipts it had never seen. *We made them ourselves* |
| Does it read meals correctly? | **Partly.** 16 of 25 foods (64%) on the test photos; calories 27% off on average, 20% in the middle |
| How well does it hear? | 12 of 12 sentences word for word (a computer voice, no noise) |

## How we test the brain

[data/eval/assistant.json](../../data/eval/assistant.json) has 162 things the owner might say. Each has the
tool that should be called, with which arguments, and words that must or must not be in the answer:

```json
{"ask": "Is Notepad still open?", "tool": "list_processes",
 "says": ["yes|is running|is open|is still"], "never": ["not running", "not open"]}
```

`scripts/evaluate/eval_assistant.py` asks the **real model** with the **real MCP tools**, but on made-up devices.
So nothing on the laptop is opened or closed, and the right answers never change.

```powershell
.\.venv\Scripts\python.exe scripts\evaluate\eval_assistant.py
```

It takes about half a minute. `--all` shows every answer, `--model <name>` tries another model.

| Kind of question | How many | Example |
|---|---|---|
| How a device is doing | 45 | "Do I need to plug in my phone?" |
| What Nexus cannot do, and questions about itself | 18 | "Turn off the Legion", "Who are you?" |
| Routines: add one, or ask about them (Day 15) | 18 | "Remind me to take my vitamins every morning at 7" |
| Notes: write one, or ask about them (Day 11) | 18 | "Did I write anything about Japan?" |
| What runs on the laptop | 15 | "What's eating all the RAM?" |
| Close an app (waits for the PIN) | 13 | "shut VS Code" |
| Music | 13 | "put on some jazz" |
| Open an app | 9 | "launch the calculator please" |
| Small talk | 7 | "Thanks!" |
| Scenes | 6 | "I'm home" |

39 of them are marked *fresh*: written after the rules were finished, and asked once before anything
was changed. Fixing the rules until the old questions pass proves little; the fresh ones show what
happens on a normal day. (Day 7 had 24 fresh ones as well: 20 of 24. They are normal questions now.)

## The score, step by step

| Step | Right | What changed |
|---|---|---|
| First prompt | 31 of 38 | |
| Better prompt, 24 new questions | 57 of 62 (new ones: 20 of 24) | "Call X for ..." for each tool; no example conversations (the model copied them) |
| Rules for fixed answers | 62 of 62 | Small talk and "shut down" no longer depend on the model |
| Music and scenes added | 57 of 62 | Eight tools at once are too many for a 3B model |
| Tools by topic | 74 of 74 | It sees music and scene tools only when the question is about them |
| 24 fresh questions, first try | **22 of 24** | |
| After fixing those two | 98 of 98 | |
| Stricter checks, first try | 101 of 104 | Real use showed that the set was too kind (see below) |
| Quiet apps, first try | 107 of 110 | The same |
| Quiet apps, fixed | 110 of 110 | |
| 16 more about charging | 126 of 126 | Found while rehearsing the demo (see below) |
| Notes added (Day 11), 10 fresh questions, first try | **6 of 10** | One of the four misses was the test's fault: its pretend search did not know "mom" |
| Notes, fixed | **142 of 142** | A question can no longer write a note; "Save a note: ..." does not need the model |
| Routines added (Day 15), 8 fresh questions, first try | **8 of 8** | The time and days come from rules, not from the model |
| Real use in the app | 1 of 2 wrong | "Did I drink water today?" got "cannot do that yet": the model took it for food |
| Routines, fixed | **162 of 162** | The hub answers questions about routines without the model |

The routine questions show why a test set is not enough: all 16 were right, and the second question in the real app
was wrong.

22 of 24 is a small sample. The true rate could be anywhere from 74% to 98% (95% interval), so it means
"good, sometimes wrong", not "92% exactly".

## The failures we fixed (NX-1003)

The worst first:

| # | What went wrong | Why | Fix |
|---|---|---|---|
| 1 | "Turn off the Legion" wanted to close Calculator and Notepad | No tool can turn it off, so the model used another one | It may only close an app **the owner named**. Fixed answer for power commands |
| 2 | "Is Notepad running?" "No", but it was | The model asked for all apps and got only the five busiest | The hub reads the app's name from the question and asks for that app |
| 3 | "How much free space is left on the laptop?" gave the Yoga, which was off | The model picked a name nobody said | "The laptop" without a name means the one that is online |
| 4 | "What uses the most memory?" gave the app with the most **CPU** | The model asked for the wrong ranking | The tool always returns both, with words that cannot be mixed up |
| 5 | Everything got worse with music and scenes (62 to 57) | Too many tools | Tools by topic |

And three smaller ones: made-up tool names ended in an empty answer (now it is told which tools exist),
"Hello Nexus" was answered with "I'm Qwen, created by Alibaba Cloud" (small talk had no instruction),
and "How was my Legion doing?" got "no issues detected" instead of numbers (now the tool's own sentence).

**None of them needed a bigger model.** Each fix is a few lines of code with its own test.

## What real use found that the test set did not

Number 2 and the last two were found by *speaking to the real hub*, when the set already said 98 of 98:

- For "Hello!" the set accepted **any** answer. Now it must be short and must not name another company.
- The made-up laptop had only four apps, so all of them were always "busy". Now it has quiet ones.

**The biggest one came last, while rehearsing the demo, when the set said 110 of 110.** With the charger in,
Nexus said "It's running on battery power". The made-up laptop was never plugged in, and one question
accepted any answer with "on battery" in it. Asked about charging in many states, the answer was wrong
**17 times out of 48**. Two fixes:

1. **Clearer words for the model.** The tool said "on battery power", and the model made "charging from
   battery power" out of it. Now it says each fact twice: "not plugged in, not charging, running on
   battery". We compared eight wordings; this one left 5 of 48 wrong.
2. **A check on the answer.** If it claims something about power, or a percentage, that the tool did not say,
   the owner gets the tool's own sentence (`made_up` in `hub/brain/checks.py`).

After both, none of 81 answers had the charging state wrong, 32 of them to new questions (read one by one).

A test set only finds the mistakes it asks about. Every mistake seen in real use becomes a new question.

## Note search (NX-1103)

Ten notes, and 20 questions that use *other* words than the notes, with the real `nomic-embed-text`:

| Questions | Result |
|---|---|
| 12 that a note answers ("workout" for "went to the gym") | The right note came first **12 of 12** times, with 0.52 to 0.69 similarity |
| 8 that no note answers ("cake recipe") | The best note still got 0.47 to 0.56 |

So there is always a "nearest" note, even for nonsense, and a limit is needed. At **0.55** the search keeps 11
of the 12 right notes and stops 7 of the 8 wrong ones. It is a small test with made-up notes; with real notes the
limit (`MIN_SIMILARITY` in `hub/basket/service.py`) may need another look.

A search takes about 0.3 s, and 0.6 s when the model has to load first.

## Speed of a spoken question (NX-804)

`scripts/evaluate/measure_voice.py` speaks six sentences twice to the real hub, with real devices:

| Step | Middle | Slowest | Where |
|---|---|---|---|
| Hear (faster-whisper small) | 2.04 s | 2.17 s | CPU |
| Think (brain and tools) | 1.12 s | 1.94 s | GPU |
| Speak (Piper) | 0.14 s | 0.66 s | CPU |
| **Total** | **3.32 s** | **4.44 s** | |

- **Why does thinking take 1.1 s here but 0.3 s in the test above?** The laptop needs about half a second
  to list its programs, and the graphics chip saves power between two questions and has to wake up.
- **Hearing is the biggest part.** A smaller Whisper model or the GPU would be faster, but names like
  "Legion" get lost, and the GPU memory belongs to the brain ([ADR-013](../design/decisions.md)).
- **From the phone, the network comes on top.** Usually it is hardly noticeable (0.04 s there and back).
  On a slow moment of mobile data, a 3-second recording once needed 6 s to arrive.

## Receipts (NX-1403)

20 receipts from made-up shops, drawn by `scripts/evaluate/make_receipts.py` with paper noise, blur and a slight turn. The rules
were tuned on 20 *other* receipts, from other shops, so these were new to the hub.

| Field | Right |
|---|---|
| Amount | 20 of 20 |
| Date | 20 of 20 |
| Shop | 20 of 20 |
| Category | 17 of 20 |
| **All fields** | **77 of 80 (96%)** |
| All four right on one receipt | 17 of 20 |

- The three mistakes are all categories, and all "Shopping" (twice called Groceries, once Bills).
- On the practice receipts it was 91% before the fixes: the model took the cash or the change for the total.
- **Real, crumpled receipts will score lower.** To test your own, put them with an `answers.json` in a folder that git
  ignores: `eval_receipts.py --folder <folder>`.

## The nightly batch: time and GPU memory (NX-1305)

Five photos on the Legion, 59.5 s in all with the new meal model (45.5 s with the old one). The hub measures this in
every batch.

| Step | Load | Read | Unload | Most GPU memory in use |
|---|---|---|---|---|
| 2 receipts (OCR on the CPU, then the brain) | 12.5 s | 20.9 s | 0.8 s | 3.3 GB |
| 3 meals (`qwen3-vl:4b-instruct`) | 10.1 s | 7.0 s | 7.8 s, with the brain back | **5.4 GB** of 6 |
| *Before:* 3 meals (`qwen2.5vl:3b`) | 5.6 s | 2.6 s | 3.7 s | 4.8 GB |

5.4 GB is close to the limit. If other programs use much of the GPU, Ollama moves a part of the model to the CPU: slower,
but it still works.

## Daily and weekly summaries (NX-1401)

23 made-up days and weeks: **22 sentences** from the brain passed the check (every number is one we gave it, no praise
or blame), 0.6 s each. The other one was replaced by the hub's own plain sentence.

## Meals (NX-1404): the weakest part

20 real photos of Indian meals from Wikimedia Commons. The right answers (`data/eval/meals/answers.json`) were
written by Claude, the AI coding assistant, from looking at each photo and its title, **before** any model saw them.
Nobody weighed the food: the right calories come from our own table too, so the error shows how well the photo was read,
not how good the table is.

Every second photo was for practice. The others were the test: no question was tuned on them.

| On the 10 test photos | First try | New question, counting fixed | **New model** |
|---|---|---|---|
| Model | `qwen2.5vl:3b` | `qwen2.5vl:3b` | **`qwen3-vl:4b-instruct`** |
| Foods found | 8/25 (32%) | 13/25 (52%) | **16/25 (64%)** |
| Foods that are not there | 14 | 15 | 14 |
| Calorie error, average | 92% | 39% | **27%** |
| Calorie error, middle | 58% | 28% | **20%** |
| Right calories inside the range | 3/10 | 5/10 | **7/10** |
| Time for each photo | 1.8 s | 2.0 s | 2.2 s |
| Foods found in the practice photos | 6/30 (20%) | 14/30 (47%) | 21/30 (70%) |
| Calorie error in the practice photos | 40% | 13% | 16% |

**What helped**

- **A newer model of the same size.** It knows masala dosa, sambar and upma, which the old one mostly missed.
- **Hints on how dishes look,** such as "yellow rice flakes: poha". The old model saw the food but called poha "rice"
  and upma "dal". The new one finds more with the hints too: 21 foods instead of 17 in practice.
- **A real bug in our code.** Eight slices of tomato were counted as eight servings of an unknown food, about 1,900
  kcal. Now pieces of a dish that comes in bowls are one bowl, and an unknown food counts once. We saw this in the
  test half, so the last two columns are not fully blind. With the new question alone the old model got 11 of 25 foods
  and 68% error.

**How to read it**

- The old model's practice error of 13% was partly **luck**: it said "dosa and poha" for poori and potato, which has
  nearly the same calories. Look at the foods found, too.
- Still bad at: bhatura (it says poori), pongal, the potato next to a poori, and plates with many things.
- Ten photos are few: one bad photo moves the average by several points.
- So the app's calories are a hint, not a diary to trust.

Your own meals: put photos and an `answers.json` in a folder that git ignores, then `eval_meals.py --folder <folder>`.
Another model: `eval_meals.py --part test --model <name>`.

## Which model?

| Model | Size on the GPU | Result |
|---|---|---|
| **`qwen2.5:3b`** | 2.2 GB | 162 of 162, 0.32 s per answer |
| `qwen3:4b` | 3.1 GB | Always thinks first: not finished after three minutes, so no score |

Worth trying next: `granite4.2:3b` and `qwen3.5:2b-q4_K_M`, both small and newer (sources in
[models.md](../guides/models.md#is-there-a-better-brain-2026-12-22)).

## What this does not tell

- We wrote the questions ourselves, in English. Another person will say things differently.
- The voice was a computer's, in silence. A real voice with a fan or music behind it is harder.
- One question at a time: the assistant does not remember the question before.
- The receipts were drawn by a program. Real ones are crumpled, faded and badly lit.
