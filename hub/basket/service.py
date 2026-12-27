"""What the hub does with the basket: used by its routes and by the assistant's note tools."""

import logging

from sqlalchemy import Engine

from hub.basket.models import BasketItem, NoteHit
from hub.basket.notes import Embedder, NoteIndex, NotesUnavailable, match_percent
from hub.basket.store import BasketStore
from hub.config import Settings, in_repo
from hub.database import BasketRecord

logger = logging.getLogger("nexus.hub.basket")

# Below this, notes have nothing to do with the question (docs/results/evaluation.md).
MIN_SIMILARITY = 0.55


def to_item(record: BasketRecord) -> BasketItem:
    return BasketItem.from_record(record)


class Basket:
    def __init__(self, engine: Engine, settings: Settings, embedder: Embedder) -> None:
        self.store = BasketStore(engine, in_repo(settings.photos_folder))
        self.index = NoteIndex(in_repo(settings.notes_index), embedder)

    def save_note(self, text: str, by: str) -> BasketItem:
        return to_item(self.store.add_note(text, by))

    def refresh_index(self) -> None:
        """After a note is saved, so the next search is quick. A failure only makes it slower."""
        try:
            self.index.sync(self.store.notes())
        except NotesUnavailable:
            logger.info("The note is saved and will be indexed at the next search")

    def search_notes(self, question: str, limit: int = 10) -> list[NoteHit]:
        """Notes that mean something like the question. Raises NotesUnavailable."""
        notes = {note.id: note for note in self.store.notes()}
        self.index.sync(list(notes.values()))
        near = dict(self.index.nearest(question, limit))
        # A name or a number ("Ravi", "9000") means little to the model, so notes that hold the
        # very words count too.
        words = question.strip().lower()
        exact = [i for i, note in notes.items() if words in (note.text or "").lower()]
        scores = {i: score for i, score in near.items() if score >= MIN_SIMILARITY and i in notes}
        scores |= {i: max(near.get(i, 0.0), MIN_SIMILARITY) for i in exact}
        best = sorted(scores.items(), key=lambda pair: pair[1], reverse=True)[:limit]
        return [NoteHit(item=to_item(notes[i]), score=match_percent(score)) for i, score in best]
