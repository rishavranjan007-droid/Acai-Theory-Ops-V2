"""QSR OpsTracker backend regression tests"""
import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://staff-execution-app.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

MANAGER = {"phone": "+919999900001", "pin": "1234"}
STAFF1 = {"phone": "+919999900002", "pin": "1111"}  # indiranagar
STAFF2 = {"phone": "+919999900003", "pin": "2222"}  # jpnagar

INDIRA_COORDS = (12.9719, 77.6412)
FAR_COORDS = (0.0, 0.0)


@pytest.fixture(scope="session")
def s():
    return requests.Session()


@pytest.fixture(scope="session")
def manager_token(s):
    r = s.post(f"{API}/auth/login", json=MANAGER, timeout=15)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="session")
def staff1_token(s):
    r = s.post(f"{API}/auth/login", json=STAFF1, timeout=15)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def auth(token):
    return {"Authorization": f"Bearer {token}"}


# ---------- Auth ----------
class TestAuth:
    def test_login_manager(self, s):
        r = s.post(f"{API}/auth/login", json=MANAGER, timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert d["role"] == "manager"
        assert d["access_token"]
        assert d["phone"] == MANAGER["phone"]

    def test_login_staff(self, s):
        r = s.post(f"{API}/auth/login", json=STAFF1, timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert d["role"] == "staff"
        assert d["store_id"] == "store-indiranagar"

    def test_login_bad_pin(self, s):
        r = s.post(f"{API}/auth/login", json={"phone": MANAGER["phone"], "pin": "9999"}, timeout=15)
        assert r.status_code == 401

    def test_login_bad_phone_format(self, s):
        r = s.post(f"{API}/auth/login", json={"phone": "abc", "pin": "1234"}, timeout=15)
        assert r.status_code == 422

    def test_auth_me(self, s, manager_token):
        r = s.get(f"{API}/auth/me", headers=auth(manager_token), timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert d["role"] == "manager"
        assert d["id"] == "user-manager-1"

    def test_auth_me_no_token(self, s):
        r = s.get(f"{API}/auth/me", timeout=15)
        assert r.status_code in (401, 403)


# ---------- Stores ----------
class TestStores:
    def test_list_stores(self, s, manager_token):
        r = s.get(f"{API}/stores", headers=auth(manager_token), timeout=15)
        assert r.status_code == 200
        stores = r.json()
        ids = {x["id"] for x in stores}
        assert "store-indiranagar" in ids
        assert "store-jpnagar" in ids
        assert len(stores) >= 2


# ---------- Staff tasks ----------
class TestStaffTasks:
    def test_staff_tasks_list(self, s, staff1_token):
        r = s.get(f"{API}/staff/tasks", headers=auth(staff1_token), timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert d["store"]["id"] == "store-indiranagar"
        assert len(d["tasks"]) > 0
        sample = d["tasks"][0]
        assert "time_block" in sample
        assert "completed" in sample
        assert isinstance(sample["completed"], bool)
        assert "date" in d

    def test_complete_task_outside_geofence(self, s, staff1_token):
        # pick any task
        r = s.get(f"{API}/staff/tasks", headers=auth(staff1_token), timeout=15)
        task = r.json()["tasks"][0]
        body = {"task_id": task["id"], "latitude": FAR_COORDS[0], "longitude": FAR_COORDS[1]}
        r2 = s.post(f"{API}/staff/tasks/complete", json=body, headers=auth(staff1_token), timeout=15)
        assert r2.status_code == 403
        assert "geofence" in r2.text.lower() or "outside" in r2.text.lower()

    def test_complete_task_mandatory_photo_missing(self, s, staff1_token):
        r = s.get(f"{API}/staff/tasks", headers=auth(staff1_token), timeout=15)
        tasks = r.json()["tasks"]
        photo_task = next((t for t in tasks if t["mandatory_photo"] and not t["completed"]), None)
        assert photo_task is not None
        body = {"task_id": photo_task["id"], "latitude": INDIRA_COORDS[0], "longitude": INDIRA_COORDS[1]}
        r2 = s.post(f"{API}/staff/tasks/complete", json=body, headers=auth(staff1_token), timeout=15)
        assert r2.status_code == 400
        assert "photo" in r2.text.lower()

    def test_complete_task_inside_geofence_no_photo_required(self, s, staff1_token):
        r = s.get(f"{API}/staff/tasks", headers=auth(staff1_token), timeout=15)
        tasks = r.json()["tasks"]
        np_task = next((t for t in tasks if not t["mandatory_photo"] and not t["completed"]), None)
        if not np_task:
            pytest.skip("No non-photo task available (may already be completed today)")
        body = {"task_id": np_task["id"], "latitude": INDIRA_COORDS[0], "longitude": INDIRA_COORDS[1]}
        r2 = s.post(f"{API}/staff/tasks/complete", json=body, headers=auth(staff1_token), timeout=15)
        assert r2.status_code == 200, r2.text
        assert r2.json()["status"] == "ok"
        # verify persisted via GET
        r3 = s.get(f"{API}/staff/tasks", headers=auth(staff1_token), timeout=15)
        completed_ids = {t["id"] for t in r3.json()["tasks"] if t["completed"]}
        assert np_task["id"] in completed_ids


# ---------- Manager endpoints ----------
class TestManager:
    def test_create_task(self, s, manager_token):
        payload = {
            "title_en": "TEST_Sanitize counter",
            "title_hi": "TEST_काउंटर साफ करें",
            "description_en": "",
            "description_hi": "",
            "time_block": "midshift",
            "start_hour": 12,
            "end_hour": 18,
            "store_id": "store-indiranagar",
            "mandatory_photo": False,
        }
        r = s.post(f"{API}/manager/tasks", json=payload, headers=auth(manager_token), timeout=15)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["title_en"] == payload["title_en"]
        assert d["store_id"] == "store-indiranagar"
        # GET to verify
        r2 = s.get(f"{API}/manager/tasks", headers=auth(manager_token), timeout=15)
        assert r2.status_code == 200
        ids = {t["id"] for t in r2.json()}
        assert d["id"] in ids

    def test_dashboard(self, s, manager_token):
        r = s.get(f"{API}/manager/dashboard", headers=auth(manager_token), timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert "date" in d
        assert len(d["stores"]) == 2
        s0 = d["stores"][0]
        assert "completion_pct" in s0
        assert set(s0["blocks"].keys()) == {"opening", "midshift", "closing"}
        assert "total" in s0["blocks"]["opening"]
        assert "completed" in s0["blocks"]["opening"]

    def test_alerts_contains_bypass(self, s, manager_token):
        r = s.get(f"{API}/manager/alerts", headers=auth(manager_token), timeout=15)
        assert r.status_code == 200
        alerts = r.json()
        assert isinstance(alerts, list)
        types = {a["type"] for a in alerts}
        assert "geofence_bypass" in types, f"Expected a geofence_bypass alert, got types={types}"

    def test_employees(self, s, manager_token):
        r = s.get(f"{API}/manager/employees", headers=auth(manager_token), timeout=15)
        assert r.status_code == 200
        emps = r.json()
        assert len(emps) == 2
        for e in emps:
            for k in ("today_completed", "on_time_pct", "photo_compliance_pct", "store_name"):
                assert k in e

    def test_staff_blocked_from_manager(self, s, staff1_token):
        r = s.get(f"{API}/manager/dashboard", headers=auth(staff1_token), timeout=15)
        assert r.status_code == 403
