"""Tests for the basket (NX-1101), voice notes (NX-1104) and note search (NX-1103).

The embedder is pretend (it counts words by topic), ChromaDB is the real one in a temp folder.
"""

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from hub.basket import NotesUnavailable, OllamaEmbedder
from hub.basket.api import MAX_PHOTO_BYTES
from hub.basket.models import MAX_NOTE
from hub.basket.notes import DOCUMENT, QUERY
from hub.main import create_app
from tests.brain.test_voice import FakeSpeech
from tests.helpers import OWNER, hub_client, hub_settings, pair

JPEG = b"\xff\xd8\xff\xe0 a photo"
TOPICS: tuple[tuple[str, ...], ...] = (
    ("bike", "car", "repair", "service"),
    ("gift", "birthday", "scarf"),
    ("milk", "shop"),
)


class FakeEmbedder:
    def __init__(self) -> None:
        self.asked: list[str] = []
        self.off = False

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        if self.off:
            raise NotesUnavailable("Note search needs Ollama")
        self.asked += texts
        return [self._numbers(text.lower()) for text in texts]

    def _numbers(self, text: str) -> list[float]:
        """How many words of each topic; the last number stands for "something else"."""
        counts = [float(sum(word in text for word in topic)) for topic in TOPICS]
        return [*counts, 0.0 if any(counts) else 1.0]


@pytest.fixture
def embedder(client: TestClient) -> FakeEmbedder:
    fake = FakeEmbedder()
    client.app.state.basket.index.embedder = fake
    return fake


def add_photo(
    client: TestClient, data: bytes = JPEG, kind: str = "meal", headers: dict = OWNER
) -> httpx.Response:
    return client.post(f"/basket/photo?kind={kind}", content=data, headers=headers)


def add_note(client: TestClient, text: str) -> dict:
    answer = client.post("/notes", json={"text": text}, headers=OWNER)
    assert answer.status_code == 201, answer.text
    return answer.json()


def basket(client: TestClient, start: datetime | None = None, end: datetime | None = None) -> list:
    now = datetime.now(UTC)
    span = {
        "start": (start or now - timedelta(hours=1)).isoformat(),
        "end": (end or now + timedelta(hours=1)).isoformat(),
    }
    answer = client.get("/basket", params=span, headers=OWNER)
    assert answer.status_code == 200, answer.text
    return answer.json()


def search(client: TestClient, words: str) -> list[str]:
    answer = client.get("/notes/search", params={"q": words}, headers=OWNER)
    assert answer.status_code == 200, answer.text
    return [hit["item"]["text"] for hit in answer.json()]


# ---- photos and the queue --------------------------------------------------------------


def test_a_photo_waits_in_the_queue_with_its_tag(client: TestClient) -> None:
    phone = pair(client, "phone", kind="phone")
    answer = add_photo(client, kind="receipt", headers=phone)

    assert answer.status_code == 201
    item = answer.json()
    assert (item["kind"], item["status"]) == ("receipt", "pending")
    assert basket(client) == [item]
    photo = client.get(item["image_url"], headers=phone)
    assert (photo.content, photo.headers["content-type"]) == (JPEG, "image/jpeg")
    assert client.get("/actions", headers=OWNER).json()[0]["detail"] == (
        "Added a receipt photo to the basket"
    )


@pytest.mark.parametrize(
    ("data", "kind", "code"),
    [
        (b"MZ a program", "meal", 400),
        (b"<svg onload=alert(1)>", "meal", 400),
        (b"", "meal", 400),
        (JPEG, "note", 422),
        (JPEG + b"x" * MAX_PHOTO_BYTES, "meal", 413),
    ],
)
def test_only_real_photos_of_a_sane_size(
    client: TestClient, tmp_path: Path, data: bytes, kind: str, code: int
) -> None:
    assert add_photo(client, data, kind).status_code == code
    assert not (tmp_path / "photos").exists()
    assert basket(client) == []


def test_a_day_is_the_phones_day_newest_first(client: TestClient) -> None:
    first, second = add_note(client, "one"), add_note(client, "two")
    india = datetime.now(UTC).astimezone().isoformat()
    assert [item["id"] for item in basket(client)] == [second["id"], first["id"]]
    now = datetime.now(UTC)
    assert basket(client, now + timedelta(minutes=1), now + timedelta(days=1)) == []
    no_zone = {"start": "2026-12-22T00:00:00", "end": india}
    assert client.get("/basket", params=no_zone, headers=OWNER).status_code == 422


def test_a_laptop_cannot_read_the_diary(client: TestClient) -> None:
    item = add_photo(client).json()
    laptop = pair(client, "yoga")
    for path in ("/notes/search?q=bike", item["image_url"]):
        assert client.get(path, headers=laptop).status_code == 403
        assert client.get(path).status_code == 401


def test_unknown_items_and_odd_ids(client: TestClient) -> None:
    assert client.get(f"/basket/{'0' * 32}/photo", headers=OWNER).status_code == 404
    odd = client.get("/basket/..%2f..%2fnexus.db/photo", headers=OWNER)
    assert odd.status_code in (404, 422)
    patch = client.patch(f"/basket/{'0' * 32}", json={"text": "x"}, headers=OWNER)
    assert patch.status_code == 404


def test_a_misread_receipt_can_be_corrected(client: TestClient) -> None:
    item = add_photo(client, kind="receipt").json()
    result = {
        "amount": 450.5,
        "currency": "INR",
        "merchant": "Big Bazaar",
        "date": "2026-12-22",
        "category": "Groceries",
    }
    path = f"/basket/{item['id']}"
    changed = client.patch(path, json={"result": result}, headers=OWNER).json()
    assert (changed["result"], changed["status"]) == (result, "processed")
    assert basket(client) == [changed]
    for wrong in ({"text": "a note"}, {}, {"result": result, "text": "both"}):
        assert client.patch(path, json=wrong, headers=OWNER).status_code == 400
    meal = {"items": [], "kcal_min": 1, "kcal_max": 2}
    assert (
        client.patch(path, json={"result": {**meal, "extra": 1}}, headers=OWNER).status_code == 422
    )


def test_deleting_removes_the_photo_the_note_and_its_index(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    photo, note = add_photo(client).json(), add_note(client, "Service the bike")
    laptop = pair(client, "yoga")
    path = f"/basket/{photo['id']}"
    assert client.delete(path, headers=laptop).status_code == 403
    with monkeypatch.context() as patch:  # a model has the file open
        patch.setattr(Path, "unlink", lambda *_a, **_k: (_ for _ in ()).throw(PermissionError()))
        assert client.delete(path, headers=OWNER).status_code == 409
    assert len(basket(client)) == 2

    with client.websocket_connect("/ws/live", headers=OWNER) as live:
        live.receive_json()
        assert client.delete(path, headers=OWNER).status_code == 204
        assert live.receive_json() == {"type": "basket_gone", "id": photo["id"]}
    assert list((tmp_path / "photos").iterdir()) == []
    assert client.delete(path, headers=OWNER).status_code == 404

    assert client.delete(f"/basket/{note['id']}", headers=OWNER).status_code == 204
    assert basket(client) == [] and search(client, "repair") == []
    assert client.app.state.basket.index._open().count() == 0


def test_apps_hear_about_new_items(client: TestClient) -> None:
    with client.websocket_connect("/ws/live", headers=OWNER) as live:
        assert live.receive_json()["type"] == "snapshot"
        item = add_photo(client).json()
        assert live.receive_json() == {"type": "basket", "item": item}


# ---- notes ------------------------------------------------------------------------------


def test_notes_are_found_by_meaning(client: TestClient, embedder: FakeEmbedder) -> None:
    add_note(client, "Service the bike on Friday")
    add_note(client, "Birthday gift for mom: a blue scarf")

    assert search(client, "car repair") == ["Service the bike on Friday"]
    assert embedder.asked[0] == f"{DOCUMENT}Service the bike on Friday"
    assert embedder.asked[-1] == f"{QUERY}car repair"
    # Every note was embedded once, when it was saved.
    assert sum(text.startswith(DOCUMENT) for text in embedder.asked) == 2


def test_a_name_is_found_by_its_letters(client: TestClient, embedder: FakeEmbedder) -> None:
    add_note(client, "Lunch with Ravi, he liked the scarf")
    add_note(client, "Buy milk")
    assert search(client, "ravi") == ["Lunch with Ravi, he liked the scarf"]


def test_a_corrected_note_is_found_by_its_new_words(
    client: TestClient, embedder: FakeEmbedder
) -> None:
    note = add_note(client, "Service the bike")
    client.patch(f"/basket/{note['id']}", json={"text": "Buy milk"}, headers=OWNER)
    assert search(client, "repair") == []
    assert search(client, "shop") == ["Buy milk"]


def test_a_note_written_while_ollama_is_off_is_found_later(
    client: TestClient, embedder: FakeEmbedder
) -> None:
    embedder.off = True
    add_note(client, "Service the bike")
    off = client.get("/notes/search?q=repair", headers=OWNER)
    assert (off.status_code, off.json()["detail"]) == (502, "Note search needs Ollama")
    embedder.off = False
    assert search(client, "repair") == ["Service the bike"]


def test_notes_and_index_survive_a_restart(
    client: TestClient, embedder: FakeEmbedder, tmp_path: Path
) -> None:
    add_note(client, "Service the bike")
    with hub_client(create_app(hub_settings(tmp_path))) as again:
        fresh = again.app.state.basket.index.embedder = FakeEmbedder()
        assert search(again, "repair") == ["Service the bike"]
        assert fresh.asked == [f"{QUERY}repair"]  # the note itself was not embedded again


def test_no_notes_no_hits(client: TestClient, embedder: FakeEmbedder) -> None:
    assert search(client, "anything") == []


def test_a_spoken_note_is_saved_as_text(client: TestClient, embedder: FakeEmbedder) -> None:
    speech = client.app.state.speech = FakeSpeech()
    speech.heard = "Today I fixed the car. " * 200
    sound = {**OWNER, "Content-Type": "audio/m4a"}
    saved = client.post("/notes/voice", content=b"m4a", headers=sound)
    assert saved.status_code == 201
    assert saved.json()["text"] == speech.heard[:MAX_NOTE].strip()
    assert saved.json()["image_url"] is None
    assert basket(client) == [saved.json()]

    speech.heard = ""
    assert client.post("/notes/voice", content=b"m4a", headers=sound).status_code == 422
    assert len(basket(client)) == 1


def test_the_audit_log_never_quotes_a_note(client: TestClient, embedder: FakeEmbedder) -> None:
    note = add_note(client, "A secret about the scarf")
    client.patch(f"/basket/{note['id']}", json={"text": "Still about a scarf"}, headers=OWNER)
    details = [entry["detail"] for entry in client.get("/actions", headers=OWNER).json()]
    assert details[:2] == ["Corrected a note", "Saved a note"]


@pytest.mark.parametrize("text", ["", "   ", "x" * (MAX_NOTE + 1)])
def test_empty_and_endless_notes_are_refused(client: TestClient, text: str) -> None:
    assert client.post("/notes", json={"text": text}, headers=OWNER).status_code == 422


def test_the_ollama_embedder(monkeypatch: pytest.MonkeyPatch) -> None:
    sent: list[dict] = []

    def post(url: str, json: dict, timeout: float) -> httpx.Response:
        sent.append(json)
        request = httpx.Request("POST", url)
        if len(sent) > 1:
            return httpx.Response(404, json={"error": "model not found"}, request=request)
        return httpx.Response(200, json={"embeddings": [[1.0, 2.0]]}, request=request)

    monkeypatch.setattr(httpx, "post", post)
    embedder = OllamaEmbedder("http://ollama", "nomic-embed-text")
    assert embedder.embed(["hello"]) == [[1.0, 2.0]]
    assert sent[0]["input"] == ["hello"]
    assert sent[0]["keep_alive"] != -1  # only the brain stays in the GPU memory
    with pytest.raises(NotesUnavailable, match="nomic-embed-text"):
        embedder.embed(["hello"])
