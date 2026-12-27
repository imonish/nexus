"""Pairing a phone with a one-time code: what the QR code from pair_phone.py does."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from hub.devices.store import Store
from hub.main import create_app
from hub.security.joining import PAGE, PairCodes, clean_code
from scripts.devices import pair_phone
from tests.helpers import OWNER, device_headers, hub_client, hub_settings, pair


@pytest.fixture
def codes(client: TestClient) -> PairCodes:
    return PairCodes(client.app.state.store.engine)


def test_a_code_gives_a_phone_its_token_once(client: TestClient, codes: PairCodes) -> None:
    code = codes.create("phone", "phone")
    assert codes.waits(code)
    typed = code.lower().replace("-", " ")  # as a person may type it
    joined = client.post("/join", json={"code": typed})
    assert joined.status_code == 200
    body = joined.json()
    assert (body["device_id"], body["kind"]) == ("phone", "phone")
    me = client.get("/me", headers=device_headers("phone", body["token"]))
    assert me.json()["name"] == "phone"

    assert not codes.waits(code)
    assert client.post("/join", json={"code": code}).status_code == 401
    entry = client.get("/actions", headers=OWNER).json()[0]
    assert (entry["action"], entry["device_id"]) == ("device.registered", "phone")
    assert clean_code(code) not in str(entry)


def test_an_old_or_replaced_code_does_nothing(
    client: TestClient, codes: PairCodes, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = codes.create("phone", "phone")
    second = codes.create("phone", "phone")
    assert client.post("/join", json={"code": first}).status_code == 401
    codes.cancel(second)
    assert client.post("/join", json={"code": second}).status_code == 401
    monkeypatch.setattr("hub.security.joining.LIFETIME", timedelta(seconds=-1))
    late = codes.create("phone", "phone")
    assert client.post("/join", json={"code": late}).status_code == 401
    assert client.app.state.store.get_device("phone") is None


def test_pairing_again_cancels_the_old_token_only_when_the_code_is_used(
    client: TestClient, codes: PairCodes
) -> None:
    old = pair(client, "phone", "phone")
    code = codes.create("phone", "phone")
    assert client.get("/me", headers=old).status_code == 200
    assert client.post("/join", json={"code": code}).status_code == 200
    assert client.get("/me", headers=old).status_code == 401


def test_guessing_is_stopped(tmp_path) -> None:
    with hub_client(create_app(hub_settings(tmp_path, wrong_tokens_per_minute=3))) as client:
        code = PairCodes(client.app.state.store.engine).create("phone", "phone")
        answers = [client.post("/join", json={"code": "AAAA-AAAA"}).status_code for _ in range(4)]
        assert answers == [401, 401, 401, 429]
        assert client.post("/join", json={"code": code}).status_code == 429


def test_the_code_is_not_stored_and_the_page_holds_no_secret(
    client: TestClient, codes: PairCodes, store: Store
) -> None:
    code = codes.create("phone", "phone")
    with codes.engine.connect() as connection:
        rows = connection.exec_driver_sql("select * from pair_codes").fetchall()
    assert clean_code(code) not in str(rows)
    page = client.get("/join")
    assert page.text == PAGE
    assert "default-src 'none'" in page.headers["content-security-policy"]


def test_the_picture_can_be_read_by_a_camera() -> None:
    cv2 = pytest.importorskip("cv2")
    np = pytest.importorskip("numpy")
    link = "http://100.64.1.2:8000/join#K7MP-2XQA"
    picture = pair_phone.qr_png(link)
    assert picture is not None
    image = cv2.imdecode(np.frombuffer(picture, np.uint8), cv2.IMREAD_GRAYSCALE)
    assert cv2.QRCodeDetector().detectAndDecode(image)[0] == link


def test_a_bad_name_is_refused(capsys: pytest.CaptureFixture[str]) -> None:
    assert pair_phone.main(["My Phone!"]) == 1
    assert "small letters" in capsys.readouterr().err
