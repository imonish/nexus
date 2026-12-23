"""Finding notes by meaning (NX-1103): the R in RAG.

An embedding model turns every note into 768 numbers, so that texts about the same thing get
similar numbers. ChromaDB keeps them on disk and finds the nearest ones to a question.

SQLite holds the notes themselves; ChromaDB is only an index that can be rebuilt. Before every
search we compare the two and embed what is new or changed. So a note that was written while
Ollama was off is never lost, only found later.
"""

import hashlib
import logging
import threading
from collections.abc import Sequence
from pathlib import Path
from typing import Any, Protocol

import httpx

from hub.database import BasketRecord

logger = logging.getLogger("nexus.hub.notes")

COLLECTION = "notes"
BATCH = 32
# Beside the brain, but not for good: only the brain stays in the GPU memory.
KEEP_ALIVE = "2m"
# nomic-embed-text was trained with these words in front; without them it finds less.
DOCUMENT, QUERY = "search_document: ", "search_query: "


class NotesUnavailable(Exception):
    """The embedding model did not answer. The message is safe to show."""


class Embedder(Protocol):
    def embed(self, texts: Sequence[str]) -> list[list[float]]: ...


class OllamaEmbedder:
    def __init__(self, url: str, model: str, timeout: float = 60) -> None:
        self.url, self.model, self.timeout = url, model, timeout

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        body = {"model": self.model, "input": list(texts), "keep_alive": KEEP_ALIVE}
        try:
            response = httpx.post(f"{self.url}/api/embed", json=body, timeout=self.timeout)
            response.raise_for_status()
            return response.json()["embeddings"]
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            logger.warning("Embedding failed: %r", exc)
            raise NotesUnavailable(
                f"Note search needs Ollama with the model {self.model} on the hub laptop"
            ) from None


def fingerprint(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:16]


class NoteIndex:
    """ChromaDB, opened at the first use: importing it takes about two seconds."""

    def __init__(self, folder: Path, embedder: Embedder) -> None:
        self.folder, self.embedder = folder, embedder
        self._collection: Any = None
        self._lock = threading.Lock()

    def _open(self) -> Any:
        if self._collection is None:
            import chromadb
            from chromadb.config import Settings

            self.folder.mkdir(parents=True, exist_ok=True)
            # It would report usage to its makers; Nexus sends nothing out.
            client = chromadb.PersistentClient(
                path=str(self.folder), settings=Settings(anonymized_telemetry=False)
            )
            self._collection = client.get_or_create_collection(
                COLLECTION, embedding_function=None, configuration={"hnsw": {"space": "cosine"}}
            )
        return self._collection

    def sync(self, notes: Sequence[BasketRecord]) -> int:
        """Make the index match the notes. Returns how many were embedded."""
        with self._lock:
            collection = self._open()
            known = collection.get(include=["metadatas"])
            have = {i: m["text"] for i, m in zip(known["ids"], known["metadatas"], strict=True)}
            want = {note.id: note.text or "" for note in notes}
            if gone := [i for i in have if i not in want]:
                collection.delete(ids=gone)
            new = [i for i, text in want.items() if have.get(i) != fingerprint(text)]
            for at in range(0, len(new), BATCH):
                ids = new[at : at + BATCH]
                collection.upsert(
                    ids=ids,
                    embeddings=self.embedder.embed([DOCUMENT + want[i] for i in ids]),
                    metadatas=[{"text": fingerprint(want[i])} for i in ids],
                )
            return len(new)

    def nearest(self, question: str, limit: int) -> list[tuple[str, float]]:
        """(note id, similarity from 0 to 1), the closest first."""
        with self._lock:
            collection = self._open()
            if not collection.count():
                return []
            found = collection.query(
                query_embeddings=self.embedder.embed([QUERY + question]),
                n_results=min(limit, collection.count()),
                include=["distances"],
            )
        pairs = zip(found["ids"][0], found["distances"][0], strict=True)
        return [(note_id, 1 - distance) for note_id, distance in pairs]


def match_percent(similarity: float) -> float:
    return round(min(1.0, max(0.0, similarity)), 2)
