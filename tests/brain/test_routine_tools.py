"""Tests for routines by voice: the owner's words decide the time, the model only the name."""

import pytest
from fastapi.testclient import TestClient

from hub.brain.routines import IN_THE_APP, NO_TIME, ONLY_ONCE, routine_tools
from hub.brain.when import said_days, said_time
from mcp_servers.routine.server import clock_words, day_words
from tests.brain.test_assistant import script, wants
from tests.helpers import OWNER

EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]


def ask(client: TestClient, text: str) -> dict:
    answer = client.post("/assistant/message", json={"text": text}, headers=OWNER)
    assert answer.status_code == 200, answer.text
    return answer.json()


def routines(client: TestClient) -> list[tuple[str, str, list[int]]]:
    found = client.get("/routines", headers=OWNER).json()
    return [(r["title"], r["time"], r["days"]) for r in found]


@pytest.mark.parametrize(
    ("words", "time"),
    [
        ("at 7 pm", "19:00"),
        ("at 7 p.m.", "19:00"),
        ("at 12 am", "00:00"),
        ("at 12:05 pm", "12:05"),
        ("at 18:30", "18:30"),
        ("at 7 in the evening", "19:00"),
        ("half past six", "06:30"),
        ("quarter to 7 pm", "18:45"),
        ("eight o\u2019clock", "08:00"),
        ("at noon", "12:00"),
        ("2 glasses of water", None),
        ("when the battery is at 20 percent", None),
        ("at 27", None),
    ],
)
def test_the_time_in_the_words(words: str, time: str | None) -> None:
    assert said_time(f"remind me every day {words}") == time


@pytest.mark.parametrize(
    ("words", "days"),
    [
        ("every day", EVERY_DAY),
        ("every evening", EVERY_DAY),
        ("on weekdays", [1, 2, 3, 4, 5]),
        ("at weekends", [0, 6]),
        ("on Friday and Monday", [1, 5]),
        ("on Tuesdays", [2]),
        ("tomorrow", []),
    ],
)
def test_the_days_in_the_words(words: str, days: list[int]) -> None:
    assert said_days(f"gym {words} at 6 pm") == days


def test_the_times_and_days_sound_right() -> None:
    assert [clock_words(t) for t in ("00:05", "12:00", "18:30")] == [
        "12:05 AM",
        "12:00 PM",
        "6:30 PM",
    ]
    assert day_words([1, 3, 5]) == "on Monday, Wednesday and Friday"
    assert [day_words(EVERY_DAY), day_words([2])] == ["every day", "on Tuesday"]


def test_the_models_time_does_not_count(client: TestClient) -> None:
    script(client, wants("add_routine", title="Gym", time="06:00", days=[0]))
    reply = ask(client, "Add a routine: gym on weekdays at 6 pm")
    assert reply["reply"] == "Added your routine Gym, on weekdays at 6:00 PM."
    assert routines(client) == [("Gym", "18:00", [1, 2, 3, 4, 5])]
    log = client.get("/audit", headers=OWNER).json()
    assert "gym" not in str(log).lower()  # that there is a new routine, not which


def test_a_made_up_title_is_not_saved(client: TestClient) -> None:
    script(
        client,
        wants("add_routine", title="Take a shower"),
        wants("add_routine", title="Drink coffee"),
        wants("add_routine", title="Drink water"),
    )
    ask(client, "Remind me to drink water every day at 8 am")
    assert routines(client) == [("Drink water", "08:00", EVERY_DAY)]


@pytest.mark.parametrize(
    ("words", "answer"),
    [
        ("Add a routine for the gym", NO_TIME),
        ("Remind me to call mom at 6 pm", ONLY_ONCE),
        ("Please delete my gym routine", IN_THE_APP),
    ],
)
def test_what_it_cannot_do_needs_no_model(client: TestClient, words: str, answer: str) -> None:
    model = script(client)
    assert ask(client, words)["reply"] == answer
    assert model.seen == [] and routines(client) == []


def test_it_says_what_is_done_today(client: TestClient) -> None:
    model = script(client)
    assert "no routines yet" in ask(client, "What are my routines?")["reply"]

    body = {"title": "Drink water", "time": "08:00", "days": EVERY_DAY}
    client.post("/routines", json=body, headers=OWNER)
    client.post("/routines", json=body | {"title": "Gym", "time": "18:30"}, headers=OWNER)
    reply = ask(client, "Did I drink my water today?")["reply"]
    assert reply == "Today: Drink water at 8:00 AM, not answered yet."
    assert model.seen == []  # the hub knows this without the model


def test_the_tools_are_offered_only_for_routines() -> None:
    assert routine_tools("How is my laptop?", ["Gym"]) == set()
    assert routine_tools("Did I go to the gym?", ["Gym"]) == {"list_routines"}
    assert routine_tools("Set a routine for 8 am", []) == {"add_routine"}
    assert routine_tools("Remind me what I wrote about mom", []) == set()


def test_a_routines_name_does_not_take_music_and_notes_away() -> None:
    for words in ("Play some gym music", "Play my daily mix", "What did I note about the gym?"):
        assert routine_tools(words, ["Gym"]) == set(), words
    assert routine_tools("Is Chrome running?", ["Run"]) == set()
    assert routine_tools("Add a routine: listen to music daily at 8 pm", []) == {"add_routine"}
