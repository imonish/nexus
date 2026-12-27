"""Tests for the assistant's note tools (NX-1102), with a scripted model."""

import pytest
from fastapi.testclient import TestClient

from hub.brain.notes import note_tools, own_words
from hub.brain.ollama import ModelAnswer
from hub.brain.topics import is_about_notes
from tests.brain.test_assistant import script, wants
from tests.helpers import OWNER
from tests.life.test_basket import FakeEmbedder, add_note, basket


@pytest.fixture
def embedder(client: TestClient) -> FakeEmbedder:
    fake = client.app.state.basket.index.embedder = FakeEmbedder()
    return fake


def ask(client: TestClient, text: str) -> dict:
    answer = client.post("/assistant/message", json={"text": text}, headers=OWNER)
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_the_assistant_saves_a_note_in_the_users_words(
    client: TestClient, embedder: FakeEmbedder
) -> None:
    model = script(client, wants("save_note", text="Purchase dairy milk tomorrow"))
    reply = ask(client, "Save a note: buy milk tmrw")
    assert reply["reply"] == "Saved your note: buy milk tmrw."
    assert [item["text"] for item in basket(client)] == ["buy milk tmrw"]
    assert model.seen == []  # the sentence says it all, so nobody asks the model


def test_the_assistant_answers_from_the_notes(client: TestClient, embedder: FakeEmbedder) -> None:
    add_note(client, "Service the bike on Friday")
    model = script(
        client,
        wants("search_notes", search="bike repair"),
        ModelAnswer(text="You planned to service the bike on Friday."),
    )
    reply = ask(client, "What did I note about the bike?")
    assert reply["reply"] == "You planned to service the bike on Friday."
    assert "Service the bike on Friday" in model.seen[-1][-1]["content"]


def test_nothing_found_is_said_plainly(client: TestClient, embedder: FakeEmbedder) -> None:
    script(client, wants("search_notes", search="bike"), ModelAnswer(text="No note about that."))
    reply = ask(client, "Do my notes say anything about the bike?")
    assert reply["tool_calls"][0]["result_summary"] == "None of your notes is about that."


def test_the_note_tools_are_offered_only_for_notes(client: TestClient) -> None:
    model = script(client, ModelAnswer(text="Fine."))
    ask(client, "How is my laptop?")
    assert "save_note" not in {tool["function"]["name"] for tool in model.tools}
    ask(client, "What is in my diary?")
    offered = {tool["function"]["name"] for tool in model.tools}
    assert "search_notes" in offered
    assert "save_note" not in offered  # a question never writes a note


@pytest.mark.parametrize(
    ("question", "note"),
    [
        ("Save a note: buy milk", "buy milk"),
        ("Please add a note that the rent is due Monday", "the rent is due Monday"),
        ("Remember that I parked on level 3", "I parked on level 3"),
        ("Remember to call the bank", "call the bank"),
        ("Note to self: renew the passport", "renew the passport"),
        ("Note down the wifi is slow", "the wifi is slow"),
        ("Write in my diary: today was good", "today was good"),
        ("Add to my notes, gym at 6", "gym at 6"),
        ("What did I note about the bike?", ""),
        ("Remember what I wrote about the bike?", ""),
        ("Notepad is open", ""),
    ],
)
def test_the_words_of_a_note(question: str, note: str) -> None:
    assert own_words(question) == note


@pytest.mark.parametrize(
    ("question", "tools"),
    [
        ("Save a note: buy milk", {"save_note"}),
        ("Can you remember my locker is number 12?", {"save_note"}),
        ("Which gift did I write down for mom?", {"search_notes"}),
        ("Remember what I wrote about the bike?", {"search_notes"}),
        ("I want to put something in my diary", {"save_note", "search_notes"}),
    ],
)
def test_a_question_cannot_write_a_note(question: str, tools: set[str]) -> None:
    assert note_tools(question) == tools


@pytest.mark.parametrize(
    ("question", "notes"),
    [
        ("What did I write about the trip?", True),
        ("Remember to call mom", True),
        ("Open Notepad", False),
        ("Is Notepad running?", False),
        ("How much battery is left?", False),
    ],
)
def test_what_sounds_like_notes(question: str, notes: bool) -> None:
    assert is_about_notes(question) is notes
