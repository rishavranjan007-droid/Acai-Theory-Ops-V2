"""QSR OpsTracker V2 backend pytest suite covering multi-store staff, shifts,
checklists, cross-midnight tasks, and date-range analytics."""
import os
import uuid
import pytest
import requests
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

MGR = {"phone": "+919999900001", "pin": "1234"}
S1 = {"phone": "+919999900002", "pin": "1111"}  # multi-store
S2 = {"phone": "+919999900003", "pin": "2222"}  # JP Nagar only


# ---------- helpers ----------
@pytest.fixture(scope="session")
def client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _login(client, creds):
    r = client.post(f"{API}/auth/login", json=creds, timeout=15)
    assert r.status_code == 200, f"login failed {r.status_code} {r.text}"
    return r.json()


@pytest.fixture(scope="session")
def mgr_tok(client):
    return _login(client, MGR)["access_token"]


@pytest.fixture(scope="session")
def s1_login(client):
    return _login(client, S1)


@pytest.fixture(scope="session")
def s2_login(client):
    return _login(client, S2)


def H(tok):
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


# ---------- 1. Auth / multi-store ----------
def test_login_staff1_returns_two_stores(s1_login):
    assert set(s1_login["store_ids"]) == {"store-indiranagar", "store-jpnagar"}
    assert s1_login["role"] == "staff"


def test_login_staff2_returns_one_store(s2_login):
    assert s2_login["store_ids"] == ["store-jpnagar"]


def test_my_stores_staff1(client, s1_login):
    r = client.get(f"{API}/staff/my-stores", headers=H(s1_login["access_token"]))
    assert r.status_code == 200
    ids = {s["id"] for s in r.json()}
    assert ids == {"store-indiranagar", "store-jpnagar"}


# ---------- 2. Shifts ----------
def test_tasks_without_shift_returns_409(client, s1_login):
    # ensure no active shift first
    client.post(f"{API}/staff/shifts/end", headers=H(s1_login["access_token"]))
    r = client.get(f"{API}/staff/tasks", headers=H(s1_login["access_token"]))
    assert r.status_code == 409


def test_shift_start_unauthorized_store_403(client, s2_login):
    r = client.post(
        f"{API}/staff/shifts/start",
        json={"store_id": "store-indiranagar"},
        headers=H(s2_login["access_token"]),
    )
    assert r.status_code == 403


def test_shift_start_and_current(client, s1_login):
    tok = s1_login["access_token"]
    r = client.post(
        f"{API}/staff/shifts/start",
        json={"store_id": "store-indiranagar"},
        headers=H(tok),
    )
    assert r.status_code == 200, r.text
    shift = r.json()
    assert shift["store_id"] == "store-indiranagar"
    assert shift["ended_at"] is None

    cur = client.get(f"{API}/staff/shifts/current", headers=H(tok))
    assert cur.status_code == 200
    body = cur.json()
    assert body["shift"]["id"] == shift["id"]
    assert body["store"]["id"] == "store-indiranagar"


def test_shift_start_ends_prior(client, s1_login):
    tok = s1_login["access_token"]
    # start again on the other store - should end prior
    r = client.post(
        f"{API}/staff/shifts/start",
        json={"store_id": "store-jpnagar"},
        headers=H(tok),
    )
    assert r.status_code == 200
    cur = client.get(f"{API}/staff/shifts/current", headers=H(tok)).json()
    assert cur["shift"]["store_id"] == "store-jpnagar"


def test_tasks_after_shift_have_window_and_overdue(client, s1_login):
    tok = s1_login["access_token"]
    r = client.get(f"{API}/staff/tasks", headers=H(tok))
    assert r.status_code == 200
    body = r.json()
    assert "tasks" in body and len(body["tasks"]) > 0
    sample = body["tasks"][0]
    for k in ("in_window", "overdue", "completed", "start_hour", "end_hour"):
        assert k in sample, f"missing {k}"
    assert isinstance(sample["in_window"], bool)
    assert isinstance(sample["overdue"], bool)


def test_end_shift_returns_409_on_tasks(client, s1_login):
    tok = s1_login["access_token"]
    r = client.post(f"{API}/staff/shifts/end", headers=H(tok))
    assert r.status_code == 200
    r2 = client.get(f"{API}/staff/tasks", headers=H(tok))
    assert r2.status_code == 409


# ---------- 3. Checklists ----------
def test_list_checklists_has_daily_per_store(client, mgr_tok):
    r = client.get(f"{API}/manager/checklists", headers=H(mgr_tok))
    assert r.status_code == 200
    cls = r.json()
    daily = [c for c in cls if c["name"] == "Daily Operations"]
    assert len(daily) >= 2
    store_ids = {c["store_id"] for c in daily}
    assert {"store-indiranagar", "store-jpnagar"}.issubset(store_ids)


def test_list_checklists_filtered_by_store(client, mgr_tok):
    r = client.get(
        f"{API}/manager/checklists",
        params={"store_id": "store-indiranagar"},
        headers=H(mgr_tok),
    )
    assert r.status_code == 200
    cls = r.json()
    assert len(cls) >= 1
    assert all(c["store_id"] == "store-indiranagar" for c in cls)


def test_create_checklist(client, mgr_tok):
    payload = {"name": f"TEST_Weekly_{uuid.uuid4().hex[:6]}", "store_id": "store-indiranagar"}
    r = client.post(f"{API}/manager/checklists", json=payload, headers=H(mgr_tok))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["name"] == payload["name"]
    assert body["store_id"] == "store-indiranagar"
    # verify persistence
    r2 = client.get(
        f"{API}/manager/checklists",
        params={"store_id": "store-indiranagar"},
        headers=H(mgr_tok),
    )
    assert any(c["id"] == body["id"] for c in r2.json())


# ---------- 4. Task creation ----------
def test_create_task_cross_midnight_no_local(client, mgr_tok):
    payload = {
        "checklist_id": "cl-daily-store-indiranagar",
        "title_en": "TEST_CM_Lock_door",
        "time_block": "closing",
        "start_hour": 23,
        "end_hour": 1,
        "store_id": "store-indiranagar",
        "mandatory_photo": False,
    }
    r = client.post(f"{API}/manager/tasks", json=payload, headers=H(mgr_tok))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["title_en"] == "TEST_CM_Lock_door"
    assert body["title_local"] in (None, "")
    assert body["start_hour"] == 23 and body["end_hour"] == 1


def test_create_task_equal_hours_422(client, mgr_tok):
    payload = {
        "checklist_id": "cl-daily-store-indiranagar",
        "title_en": "TEST_bad",
        "time_block": "opening",
        "start_hour": 7,
        "end_hour": 7,
        "store_id": "store-indiranagar",
    }
    r = client.post(f"{API}/manager/tasks", json=payload, headers=H(mgr_tok))
    assert r.status_code == 422


# ---------- 5. Analytics ----------
ANALYTICS_KEYS = {"id", "label", "completed", "expected", "completion_pct", "on_time_pct", "photo_compliance_pct"}


def test_analytics_store_view(client, mgr_tok):
    r = client.get(
        f"{API}/manager/analytics",
        params={"view": "store", "start_date": "2026-02-01", "end_date": "2026-02-07"},
        headers=H(mgr_tok),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["days"] == 7
    assert body["view"] == "store"
    assert len(body["rows"]) >= 2
    for row in body["rows"]:
        assert ANALYTICS_KEYS.issubset(row.keys())


def test_analytics_checklist_view(client, mgr_tok):
    r = client.get(
        f"{API}/manager/analytics",
        params={"view": "checklist", "start_date": "2026-02-01", "end_date": "2026-02-07"},
        headers=H(mgr_tok),
    )
    assert r.status_code == 200
    body = r.json()
    assert body["view"] == "checklist"
    assert len(body["rows"]) >= 1
    for row in body["rows"]:
        assert ANALYTICS_KEYS.issubset(row.keys())


def test_analytics_employee_view(client, mgr_tok):
    r = client.get(
        f"{API}/manager/analytics",
        params={"view": "employee", "start_date": "2026-02-01", "end_date": "2026-02-07"},
        headers=H(mgr_tok),
    )
    assert r.status_code == 200
    body = r.json()
    assert body["view"] == "employee"
    assert len(body["rows"]) >= 1
    for row in body["rows"]:
        assert row["expected"] is None
        assert row["completion_pct"] is None
        assert row["on_time_pct"] is not None
        assert row["photo_compliance_pct"] is not None


def test_analytics_invalid_daterange_422(client, mgr_tok):
    r = client.get(
        f"{API}/manager/analytics",
        params={"view": "store", "start_date": "2026-02-10", "end_date": "2026-02-01"},
        headers=H(mgr_tok),
    )
    assert r.status_code == 422
