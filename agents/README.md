# agents/

Small programs that run on a laptop and talk to the hub.

- [`windows/`](windows/README.md): the **laptop agent**. It reports battery, processor and memory every 5 seconds, and opens or closes apps
  when the hub asks. Every laptop you want to control runs it.
- `wake/`: the **wake word listener**, optional. It waits for "Hey Jarvis" on the hub laptop and asks the assistant.

The phone has its own agent inside the app: [`mobile/lib/agent/`](../mobile/lib/agent).
