# Retrospective (NX-1505)

What worked, what did not, and what to fix next. Taken from the daily log ([progress.md](../progress.md)) and the
scores ([evaluation.md](evaluation.md)).

**The plan was 15 days. The commits run from 19 to 27 December 2026.** Claude Code wrote most of the code; the owner set the
goals, made the decisions, and tested on the real devices.

## What worked

| What | Why it helped |
|---|---|
| **The 6 GB limit came first** | It decided the design: one small model stays loaded, speech runs on the CPU, photos wait for the night. The batch never used more than 5.4 GB. |
| **The model proposes, the code decides** | The model never closes an app, never sets a time and never counts. A mistake by the model is a wrong sentence, not a wrong action. |
| **Questions it had never seen** | Old questions said 100%. 24 new ones said 22 of 24. Only the second number is honest. |
| **A test for each bug** | Over 500 tests now. Changing the whole look of the app was not scary. |
| **Writing down decisions** | 26 short records say what was chosen and what it costs. They are also the interview notes. |

## What did not work

| What happened | What we learned |
|---|---|
| **The app list froze the whole phone.** It drew 315 rows with live blur. In the browser it was fine. | Try heavy screens on the real phone first. The live 3D lion now has a still picture to fall back on. |
| **Voice upload failed, but only on the phone.** | The browser is not the phone. |
| **The test set said 110 of 110, and "Is it charging?" was often wrong** (17 of 48). | A test only finds what you thought of. Use the app like a person. |
| **"Local-first" was not completely true.** At every start the speech library asked huggingface.co for a newer model. Found on the last day. | Check a promise with the internet blocked. A test guards it now. |
| **Android builds lost an evening** to paths longer than 260 characters. | Build from a short folder (`C:\nx`). |
| **Meals are weak:** 64% of foods found. | A small vision model is not enough. Show a range, and let the owner correct it. |

## What to fix next

1. **Correct a meal by hand.** The weakest part needs a human.
2. **Real receipts.** 96% is on receipts we made ourselves. Real, crumpled ones will be worse.
3. **Real voices.** Hearing was tested with a computer voice in a quiet room.
4. **The Yoga.** The agent is ready, but the second laptop is not connected (NX-104, NX-405).
5. **Tokens that expire.** Pairing with a QR code came on the last day; tokens still live forever.
6. **Remember the question before,** so "and the Yoga?" works.
7. **Build the Docker image.** The files are tested, the image was never built (NX-1501).

## If I started again

Two days earlier on the real phone, a set of unseen questions from the first day of the brain, and one test that runs
everything with the internet switched off.
