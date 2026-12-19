# agents/windows/

A small Python agent that runs on each Windows laptop (the Legion and the Yoga).

It will:

- authenticate to the hub with a pairing token,
- report status (CPU, RAM, battery, disk, top processes) using `psutil`,
- run remote actions the hub sends (risky ones only after a confirmation step).

Built on Day 2. The Android agent lives inside `mobile/`, not here.
