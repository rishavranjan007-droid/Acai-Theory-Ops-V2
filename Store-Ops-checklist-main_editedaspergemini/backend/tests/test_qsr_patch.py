"""QSR OpsTracker — PATCH endpoint tests (stores/tasks/staff/managers)."""
import os
import time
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


def auth(tok):
    return {"Authorization": f"Bearer {tok['access_token']}"}


# ---------- PATCH /api/stores/{id} ----------
class TestPatchStore:
    def test_patch_store_updates_name_address_radius(self, s, mgr_tok):
        # create a throwaway store
        create = s.post(f"{API}/stores", headers=auth(mgr_tok), json={
            "name": "TEST_patch_store", "address": "old addr",
            "latitude": 12.5, "longitude": 77.5, "radius_meters": 50,
        }, timeout=15)
        assert create.status_code == 200, create.text
        sid = create.json()["id"]

        r = s.patch(f"{API}/stores/{sid}", headers=auth(mgr_tok), json={
            "name": "TEST_patch_store_renamed",
            "address": "new addr",
            "radius_meters": 120,
        }, timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["id"] == sid
        assert body["name"] == "TEST_patch_store_renamed"
        assert body["address"] == "new addr"
        assert body["radius_meters"] == 120
        # latitude/longitude unchanged
        assert body["latitude"] == 12.5

        # GET to verify persistence
        listing = s.get(f"{API}/stores", headers=auth(mgr_tok), timeout=15).json()
        match = [x for x in listing if x["id"] == sid][0]
        assert match["name"] == "TEST_patch_store_renamed"
        assert match["radius_meters"] == 120

        # cleanup
        s.post(f"{API}/stores/{sid}/delete", headers=auth(mgr_tok),
               json={"pin": "1234"}, timeout=15)

    def test_patch_store_not_found(self, s, mgr_tok):
        r = s.patch(f"{API}/stores/non-existent-id", headers=auth(mgr_tok), json={
            "name": "x",
        }, timeout=15)
        assert r.status_code == 404, r.text


# ---------- PATCH /api/manager/tasks/{id} ----------
class TestPatchTask:
    @pytest.fixture
    def task_id(self, s, mgr_tok):
        r = s.post(f"{API}/manager/tasks", headers=auth(mgr_tok), json={
            "checklist_id": "cl-daily-store-indiranagar",
            "title_en": "TEST_patch_task",
            "start_time": "08:00", "end_time": "09:00",
            "store_id": "store-indiranagar",
            "mandatory_photo": True,
        }, timeout=15)
        assert r.status_code == 200, r.text
        return r.json()["id"]

    def test_patch_task_full_fields(self, s, mgr_tok, task_id):
        r = s.patch(f"{API}/manager/tasks/{task_id}", headers=auth(mgr_tok), json={
            "title_en": "TEST_patch_task_renamed",
            "start_time": "10:00",
            "end_time": "11:30",
            "mandatory_photo": False,
            "active": True,
        }, timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["id"] == task_id
        assert body["title_en"] == "TEST_patch_task_renamed"
        assert body["start_time"] == "10:00"
        assert body["end_time"] == "11:30"
        assert body["mandatory_photo"] is False
        assert body["active"] is True

    def test_patch_task_invalid_start_time(self, s, mgr_tok, task_id):
        r = s.patch(f"{API}/manager/tasks/{task_id}", headers=auth(mgr_tok), json={
            "start_time": "25:00",
        }, timeout=15)
        assert r.status_code == 422, r.text

    def test_patch_task_equal_start_end(self, s, mgr_tok, task_id):
        r = s.patch(f"{API}/manager/tasks/{task_id}", headers=auth(mgr_tok), json={
            "start_time": "10:00",
            "end_time": "10:00",
        }, timeout=15)
        assert r.status_code == 422, r.text

    def test_patch_task_not_found(self, s, mgr_tok):
        r = s.patch(f"{API}/manager/tasks/does-not-exist", headers=auth(mgr_tok), json={
            "title_en": "x",
        }, timeout=15)
        assert r.status_code == 404, r.text


# ---------- PATCH /api/manager/staff/{id} ----------
class TestPatchStaff:
    @pytest.fixture(scope="class")
    def staff_id(self, s, mgr_tok):
        phone = f"+91999992{int(time.time() * 1000) % 100000:05d}"
        r = s.post(f"{API}/manager/staff", headers=auth(mgr_tok), json={
            "name": "TEST_patch_staff", "phone": phone, "pin": "5555",
            "designation": "Store Partner",
            "store_ids": ["store-jpnagar"],
        }, timeout=15)
        assert r.status_code == 200, r.text
        return r.json()["id"]

    def test_patch_staff_name_designation_stores(self, s, mgr_tok, staff_id):
        r = s.patch(f"{API}/manager/staff/{staff_id}", headers=auth(mgr_tok), json={
            "name": "TEST_patch_staff_renamed",
            "designation": "Store Manager",
            "store_ids": ["store-indiranagar", "store-jpnagar"],
        }, timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["id"] == staff_id
        assert body["name"] == "TEST_patch_staff_renamed"
        assert body["designation"] == "Store Manager"
        assert set(body["store_ids"]) == {"store-indiranagar", "store-jpnagar"}
        # GET to verify
        lst = s.get(f"{API}/manager/staff", headers=auth(mgr_tok), timeout=15).json()
        match = [u for u in lst if u["id"] == staff_id][0]
        assert match["designation"] == "Store Manager"

    def test_patch_staff_invalid_designation(self, s, mgr_tok, staff_id):
        r = s.patch(f"{API}/manager/staff/{staff_id}", headers=auth(mgr_tok), json={
            "designation": "Ninja",
        }, timeout=15)
        assert r.status_code == 422, r.text


# ---------- PATCH /api/owner/managers/{id} ----------
class TestPatchManagerRBAC:
    @pytest.fixture
    def mgr_user_id(self, s, owner_tok):
        phone = f"+91999993{int(time.time()) % 100000:05d}"
        r = s.post(f"{API}/owner/managers", headers=auth(owner_tok), json={
            "name": "TEST_patch_mgr", "phone": phone, "pin": "1212",
            "store_ids": ["store-indiranagar"],
        }, timeout=15)
        assert r.status_code == 200, r.text
        return r.json()["id"]

    def test_owner_can_patch_manager(self, s, owner_tok, mgr_user_id):
        r = s.patch(f"{API}/owner/managers/{mgr_user_id}", headers=auth(owner_tok), json={
            "name": "TEST_patch_mgr_renamed",
            "store_ids": ["store-indiranagar", "store-jpnagar"],
        }, timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["id"] == mgr_user_id
        assert body["name"] == "TEST_patch_mgr_renamed"
        assert set(body["store_ids"]) == {"store-indiranagar", "store-jpnagar"}

    def test_manager_forbidden_from_patch_manager(self, s, mgr_tok, owner_tok):
        # create a target manager via owner first
        phone = f"+91999994{int(time.time()) % 100000:05d}"
        c = s.post(f"{API}/owner/managers", headers=auth(owner_tok), json={
            "name": "TEST_patch_mgr_target", "phone": phone, "pin": "1212",
            "store_ids": [],
        }, timeout=15)
        assert c.status_code == 200
        target_id = c.json()["id"]

        r = s.patch(f"{API}/owner/managers/{target_id}", headers=auth(mgr_tok), json={
            "name": "should-not-work",
        }, timeout=15)
        assert r.status_code == 403, r.text
