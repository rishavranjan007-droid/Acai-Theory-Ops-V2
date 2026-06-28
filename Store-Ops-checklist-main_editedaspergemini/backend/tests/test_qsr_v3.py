"""QSR OpsTracker v3 backend pytest suite (Açaí Theory iteration)."""
import os
import pytest
import requests
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")

BASE_URL = (os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
assert BASE_URL, "EXPO_PUBLIC_BACKEND_URL missing from frontend/.env"
API = f"{BASE_URL}/api"

OWNER = ("+919999900000", "9999")
MANAGER = ("+919999900001", "1234")
STAFF1 = ("+919999900002", "1111")  # Store Partner — multi-store
STAFF2 = ("+919999900003", "2222")  # Store Manager — JP Nagar only


# ---------- shared helpers ----------
@pytest.fixture(scope="session")
def s():
    sess = requests.Session()
    sess.headers["Content-Type"] = "application/json"
    return sess


def _login(s, phone, pin):
    r = s.post(f"{API}/auth/login", json={"phone": phone, "pin": pin}, timeout=15)
    assert r.status_code == 200, f"login {phone} -> {r.status_code} {r.text}"
    return r.json()


@pytest.fixture(scope="session")
def owner_tok(s):
    return _login(s, *OWNER)


@pytest.fixture(scope="session")
def mgr_tok(s):
    return _login(s, *MANAGER)


@pytest.fixture(scope="session")
def staff1_tok(s):
    return _login(s, *STAFF1)


def auth(tok):
    return {"Authorization": f"Bearer {tok['access_token']}"}


# ---------- AUTH ----------
class TestAuth:
    def test_owner_login_role_and_empty_store_ids(self, owner_tok):
        assert owner_tok["role"] == "owner"
        assert owner_tok["store_ids"] == []
        assert owner_tok["name"]

    def test_staff1_login_has_designation(self, staff1_tok):
        assert staff1_tok["role"] == "staff"
        assert staff1_tok["designation"] in ("Store Partner", "Store Manager")
        assert staff1_tok["designation"] == "Store Partner"

    def test_manager_login(self, mgr_tok):
        assert mgr_tok["role"] == "manager"
        assert len(mgr_tok["store_ids"]) >= 1


# ---------- DASHBOARD / STORE-DETAIL ----------
class TestDashboard:
    def test_manager_dashboard_shape(self, s, mgr_tok):
        r = s.get(f"{API}/manager/dashboard", headers=auth(mgr_tok), timeout=15)
        assert r.status_code == 200
        body = r.json()
        assert "stores" in body and isinstance(body["stores"], list) and body["stores"]
        row = body["stores"][0]
        for k in ("task_completion_pct", "checklist_completion_pct",
                  "checklists_passed", "checklists_total", "store"):
            assert k in row, f"missing key {k}"
        # old 'blocks' must NOT be present
        assert "blocks" not in row

    def test_store_detail_shape(self, s, mgr_tok):
        r = s.get(f"{API}/manager/store-detail/store-indiranagar",
                  headers=auth(mgr_tok), timeout=15)
        assert r.status_code == 200
        body = r.json()
        assert body["store"]["id"] == "store-indiranagar"
        assert isinstance(body["checklists"], list) and body["checklists"]
        cl = body["checklists"][0]
        for k in ("checklist", "total_tasks", "completed_tasks",
                  "completion_pct", "last_interaction_at"):
            assert k in cl


# ---------- ANALYTICS ----------
class TestAnalytics:
    def test_analytics_checklist_series_one_per_day(self, s, mgr_tok):
        r = s.get(
            f"{API}/manager/analytics/checklist",
            params={"checklist_id": "cl-daily-store-indiranagar",
                    "start_date": "2026-06-20", "end_date": "2026-06-26"},
            headers=auth(mgr_tok), timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert "overall_pct" in body
        assert len(body["series"]) == 7
        for d in body["series"]:
            assert {"date", "completed", "expected", "pct"} <= d.keys()

    def test_analytics_checklist_day(self, s, mgr_tok):
        r = s.get(
            f"{API}/manager/analytics/checklist-day",
            params={"checklist_id": "cl-daily-store-indiranagar", "date": "2026-06-26"},
            headers=auth(mgr_tok), timeout=15)
        assert r.status_code == 200
        body = r.json()
        assert "rows" in body and isinstance(body["rows"], list)


# ---------- TASK CREATE (HH:MM) ----------
class TestTaskCreate:
    def test_create_task_hhmm_ok(self, s, mgr_tok):
        r = s.post(f"{API}/manager/tasks", headers=auth(mgr_tok), json={
            "checklist_id": "cl-daily-store-indiranagar",
            "title_en": "TEST_v3_task",
            "start_time": "09:00", "end_time": "12:00",
            "store_id": "store-indiranagar",
            "mandatory_photo": False,
        }, timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["start_time"] == "09:00" and body["end_time"] == "12:00"
        assert body.get("title_local") is None
        # cleanup
        # no delete endpoint — leave; harmless TEST_ task

    def test_create_task_invalid_hhmm(self, s, mgr_tok):
        r = s.post(f"{API}/manager/tasks", headers=auth(mgr_tok), json={
            "checklist_id": "cl-daily-store-indiranagar",
            "title_en": "TEST_bad",
            "start_time": "25:00", "end_time": "12:00",
            "store_id": "store-indiranagar",
        }, timeout=15)
        assert r.status_code == 422, r.text

    def test_create_task_cross_midnight(self, s, mgr_tok):
        r = s.post(f"{API}/manager/tasks", headers=auth(mgr_tok), json={
            "checklist_id": "cl-daily-store-indiranagar",
            "title_en": "TEST_v3_cross_midnight",
            "start_time": "23:00", "end_time": "01:00",
            "store_id": "store-indiranagar",
        }, timeout=15)
        assert r.status_code == 200, r.text


# ---------- STORE DELETE WITH PIN ----------
class TestStoreDelete:
    def test_delete_store_pin_flow(self, s, mgr_tok):
        # create a throwaway store first
        store = s.post(f"{API}/stores", headers=auth(mgr_tok), json={
            "name": "TEST_v3_DELETE_ME", "address": "x",
            "latitude": 12.0, "longitude": 77.0, "radius_meters": 50,
        }, timeout=15).json()
        sid = store["id"]

        # wrong PIN -> 401
        r = s.post(f"{API}/stores/{sid}/delete", headers=auth(mgr_tok),
                   json={"pin": "0000"}, timeout=15)
        assert r.status_code == 401, r.text

        # correct PIN -> 200
        r = s.post(f"{API}/stores/{sid}/delete", headers=auth(mgr_tok),
                   json={"pin": "1234"}, timeout=15)
        assert r.status_code == 200, r.text
        assert r.json()["deleted"] == sid

        # gone from GET /api/stores
        listing = s.get(f"{API}/stores", headers=auth(mgr_tok), timeout=15).json()
        assert all(x["id"] != sid for x in listing)
        # checklists wiped
        cls = s.get(f"{API}/manager/checklists",
                    params={"store_id": sid},
                    headers=auth(mgr_tok), timeout=15).json()
        assert cls == []


# ---------- STAFF LEDGER ----------
class TestStaffLedger:
    def test_create_staff_ok(self, s, mgr_tok):
        # use a unique throwaway phone every run
        import time
        phone = f"+91999990{int(time.time()) % 100000:05d}"
        r = s.post(f"{API}/manager/staff", headers=auth(mgr_tok), json={
            "name": "TEST_v3_staff", "phone": phone, "pin": "5555",
            "designation": "Store Partner",
            "store_ids": ["store-jpnagar"],
        }, timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["designation"] == "Store Partner"
        # visible in list
        lst = s.get(f"{API}/manager/staff", headers=auth(mgr_tok), timeout=15).json()
        assert any(u["phone"] == phone for u in lst)

    def test_create_staff_bad_designation(self, s, mgr_tok):
        r = s.post(f"{API}/manager/staff", headers=auth(mgr_tok), json={
            "name": "TEST_bad", "phone": "+919999998877", "pin": "5555",
            "designation": "Ninja", "store_ids": ["store-jpnagar"],
        }, timeout=15)
        assert r.status_code == 422, r.text


# ---------- OWNER MANAGER LEDGER RBAC ----------
class TestOwnerRBAC:
    def test_owner_can_create_manager(self, s, owner_tok):
        import time
        phone = f"+91999991{int(time.time()) % 100000:05d}"
        r = s.post(f"{API}/owner/managers", headers=auth(owner_tok), json={
            "name": "TEST_v3_mgr", "phone": phone, "pin": "1212",
            "store_ids": [],
        }, timeout=15)
        assert r.status_code == 200, r.text

    def test_manager_forbidden_from_owner_endpoint(self, s, mgr_tok):
        r = s.post(f"{API}/owner/managers", headers=auth(mgr_tok), json={
            "name": "TEST_v3_mgr2", "phone": "+919999992222", "pin": "1212",
            "store_ids": [],
        }, timeout=15)
        assert r.status_code == 403, r.text


# ---------- TEST MODE BYPASS + WIPE ----------
class TestModeAndWipe:
    def test_test_mode_bypasses_geofence_and_wipe(self, s, staff1_tok):
        # start a shift
        h = auth(staff1_tok)
        s.post(f"{API}/staff/shifts/end", headers=h, timeout=15)
        sh = s.post(f"{API}/staff/shifts/start", headers=h,
                    json={"store_id": "store-indiranagar"}, timeout=15)
        assert sh.status_code == 200, sh.text

        tasks = s.get(f"{API}/staff/tasks", headers=h, timeout=15).json()["tasks"]
        assert tasks
        task_id = tasks[0]["id"]

        # very far-away coords; without is_test=True we'd get 403
        r = s.post(f"{API}/staff/tasks/complete", headers=h, json={
            "task_id": task_id, "latitude": 0.0, "longitude": 0.0,
            "is_test": True,
        }, timeout=15)
        assert r.status_code == 200, r.text

        # wipe test data
        mgr_h = auth(_login(s, *MANAGER))
        w = s.post(f"{API}/manager/wipe-test-data", headers=mgr_h, timeout=15)
        assert w.status_code == 200
        assert "deleted" in w.json() and w.json()["deleted"] >= 1

        # end shift cleanup
        s.post(f"{API}/staff/shifts/end", headers=h, timeout=15)
