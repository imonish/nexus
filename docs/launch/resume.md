# Resume lines (NX-1504)

Pick **one** size. Every number is measured and written down in [evaluation.md](../evaluation.md), so you can prove it.

## One line

> **Nexus, a local-first AI agent hub** (Python, FastAPI, MCP, Ollama, React Native): voice control for a laptop and phone by a 3B
> model on a 6 GB GPU; 22 of 24 unseen questions right on the first try, answers aloud in about 3 seconds, no cloud AI.

## Three points under a project heading

**Nexus: personal AI agent hub** · Python, FastAPI, MCP, Ollama, ChromaDB, React Native · 2026

- Built an agent that runs fully on a 6 GB laptop GPU: speech to text, a 3B model that calls tools over the Model Context
  Protocol, and text to speech, in **3.3 s** from question to spoken answer.
- Wrote an evaluation set of 162 questions; on 24 it had never seen, **22 were right on the first try**. Receipts:
  **77 of 80** fields read correctly on test receipts I made; meal photos: 64% of foods found.
- Kept it safe: the model can only *propose* risky actions, the owner confirms with a PIN, every action is in an audit log.
  Over **500 automated tests**.

## Be ready to explain

- **How it was built.** The commits say that Claude Code helped, so say it first: "I built it with an AI coding assistant. I chose
  the plan, tested it on my devices, and can explain each decision." Then explain one, for example why the model may not close an app itself.
- **How long it took.** The *plan* was 15 days. The commits run from 19 to 27 December 2026. Say "planned as three sprints".
- **What is not finished.** The second laptop is not connected yet, and the Docker image was never built.
