# mcp_servers/

Tool servers the brain can call through the Model Context Protocol (MCP). One folder per server:

| Server    | What it does                                     | Sprint |
|-----------|--------------------------------------------------|--------|
| `device`  | Read device status, run safe remote actions      | 2      |
| `speech`  | Speech to text (faster-whisper), text to speech (Piper) | 2 |
| `notes`   | Save and search notes (ChromaDB RAG)              | 3      |
| `receipt` | Read receipts with PaddleOCR                      | 3      |
| `vision`  | Describe meals with a small vision-language model | 3      |
| `routine` | Routines, reminders and check-ins                 | 3      |

Rule: any server that needs a model loads it on demand and unloads it after use,
because only the brain model may stay in the 6 GB of VRAM.
