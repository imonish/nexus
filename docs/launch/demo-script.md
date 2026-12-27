# Demo: three minutes

For an interview or a recording. Start the hub and the agent a few minutes before, so the brain is loaded.

| Time | Show | Say |
|---|---|---|
| 0:00 | Home screen: the lion, live numbers | "One app for my devices. Everything runs on my own laptop: no cloud AI, no paid API." |
| 0:20 | Hold the mic in the bottom bar: "Is my laptop charging?" | "Speech to text, a 3B model picks a tool over MCP, text to speech. About three seconds." |
| 0:45 | "Open the calculator", then "Close the calculator" | "Opening is harmless. Closing can lose work, so the model may only *propose* it, and I confirm with a PIN." |
| 1:10 | "Remind me to drink water every day at 8 PM", then the Life tab | "The model only finds the name. The time comes from rules, because a wrong reminder is worse than none." |
| 1:35 | Basket: a receipt, **Read now** | "The GPU has 6 GB, so the photos wait in a queue, and one model at a time reads them." |
| 2:10 | "What did I note about the bike?" | "Notes are searched by meaning with a local vector database. That is RAG." |
| 2:30 | Weekly report | "Python counts, the model only writes the sentence, and the hub checks every number in it." |
| 2:45 | More → All activity | "Every action is in the audit log." |

If the phone or the network fails: play `docs/demo/nexus-demo.mp4`.

## Questions they may ask

- **How do you know that it works?** 162 test questions, and a separate score for questions it had never seen: 22 of 24.
  The full story, with the mistakes, is in [evaluation.md](../results/evaluation.md).
- **Why such a small model?** It must stay in 6 GB next to one other model, and answer in under a second. Rules around it make
  up for its size ([ADR-001](../design/decisions.md), [ADR-012](../design/decisions.md)).
- **What was hard?** The test set said 100%, and the second question in the real app failed. Now every mistake found in real
  use becomes a test question.
- **What is weak?** Meals: it finds about two of three foods. The report says "about", and the app shows a range.
- **What if someone steals the phone?** Without the PIN they can open allowed apps, but not close anything. One command on the hub
  cancels the phone's token ([security.md](../design/security.md)).
