"""
QSR OpsTracker v5 backend tests — focus on NEW v5 endpoints on top of v4.

Covers:
- Owner super-user expansion (POST/GET /api/owner/owners)
- Custom Audit Checklists CRUD (/api/audit-checklists*)
- Audit submission (/api/audit-checklists/submit, /api/audit-submissions)
- Combined audits feed (/api/audits/all)
- Light regression on a v4 endpoint set (training list, manager alerts, analytics export,
  store delete owner-only, manager/audit submit)

Run:
    pytest /app/backend/tests/test_qsr_v5.py -v \
      --junitxml=/app/test_reports/pytest/v5_results.xml
"""
import os
import uuid
from datetime import datetime, timezone

import pytest
import requests

BASE_URL = (
    os.environ.get("EXPO_BACKEND_URL")
    or os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or "http://localhost:8001"
).rstrip("/")
API = f"{BASE_URL}/api"

OWNER = {"phone": "+919999900000", "pin": "9999"}
MANAGER = {"phone": "+919999900001", "pin": "1234"}  # indiranagar + jpnagar
STAFF1 = {"phone": "+919999900002", "pin": "1111"}

INDIRANAGAR = "store-indiranagar"
JPNAGAR = "store-jpnagar"
INDI_LAT, INDI_LNG = 12.9719, 77.6412


def _login(creds):
    r = requests.post(f"{API}/auth/login", json=creds, timeout=15)
    assert r.status_code == 200, f"login failed {creds['phone']}: {r.status_code} {r.text}"
    return r.json()


def H(tok):
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


# ---------------- session fixtures ----------------
@pytest.fixture(scope="session")
def owner_tok():
    return _login(OWNER)["access_token"]


@pytest.fixture(scope="session")
def manager_tok():
    return _login(MANAGER)["access_token"]


@pytest.fixture(scope="session")
def staff1_tok():
    return _login(STAFF1)["access_token"]


# Track created sub-owner phone(s) so we can attempt cleanup at end (best-effort).
_CREATED_OWNERS: list[dict] = []
_CREATED_CHECKLISTS: list[str] = []


# =====================================================
# 1. Owner super-user expansion
# =====================================================
class TestOwnerExpansion:
    def test_create_owner_as_owner(self, owner_tok):
        phone = f"+9199888{datetime.now().strftime('%H%M%S')}"  # 13-digit-ish unique
        # Ensure it matches PHONE_RE: + then 10-15 digits
        phone = "+91" + str(int(datetime.now().timestamp()))[-10:]
        body = {"name": "TEST_subowner", "phone": phone, "pin": "4321"}
        r = requests.post(f"{API}/owner/owners", json=body, headers=H(owner_tok), timeout=15)
        assert r.status_code == 200, r.text
        doc = r.json()
        assert doc["role"] == "owner"
        assert doc["phone"] == phone
        assert "pin_hash" not in doc
        assert doc["name"] == "TEST_subowner"
        assert doc["id"].startswith("user-owner-")
        _CREATED_OWNERS.append({"phone": phone, "pin": "4321", "id": doc["id"]})

    def test_create_owner_as_manager_forbidden(self, manager_tok):
        body = {"name": "TEST_no", "phone": "+919999988877", "pin": "1212"}
        r = requests.post(f"{API}/owner/owners", json=body, headers=H(manager_tok), timeout=15)
        assert r.status_code == 403, r.text

    def test_create_owner_duplicate_phone(self, owner_tok):
        # owner-1 owner already exists as +919999900000
        body = {"name": "TEST_dup", "phone": OWNER["phone"], "pin": "4321"}
        r = requests.post(f"{API}/owner/owners", json=body, headers=H(owner_tok), timeout=15)
        assert r.status_code == 409, r.text

    def test_create_owner_bad_phone(self, owner_tok):
        body = {"name": "TEST_bp", "phone": "notaphone", "pin": "4321"}
        r = requests.post(f"{API}/owner/owners", json=body, headers=H(owner_tok), timeout=15)
        assert r.status_code == 422, r.text

    def test_create_owner_bad_pin(self, owner_tok):
        body = {"name": "TEST_bp2", "phone": "+919998877665", "pin": "12"}
        r = requests.post(f"{API}/owner/owners", json=body, headers=H(owner_tok), timeout=15)
        assert r.status_code == 422, r.text

    def test_list_owners_includes_new(self, owner_tok):
        r = requests.get(f"{API}/owner/owners", headers=H(owner_tok), timeout=15)
        assert r.status_code == 200, r.text
        lst = r.json()
        assert isinstance(lst, list)
        if _CREATED_OWNERS:
            new_phone = _CREATED_OWNERS[-1]["phone"]
            phones = [u["phone"] for u in lst]
            assert new_phone in phones, f"new owner {new_phone} not in {phones}"
            # also ensure no pin_hash leaked
            for u in lst:
                assert "pin_hash" not in u

    def test_new_owner_can_login_and_use_owner_routes(self):
        assert _CREATED_OWNERS, "no sub-owner created in prior test"
        creds = {"phone": _CREATED_OWNERS[-1]["phone"], "pin": _CREATED_OWNERS[-1]["pin"]}
        r = requests.post(f"{API}/auth/login", json=creds, timeout=15)
        assert r.status_code == 200, r.text
        new_tok = r.json()["access_token"]
        assert r.json()["role"] == "owner"
        # Owner-only route — list managers
        r2 = requests.get(f"{API}/owner/managers", headers=H(new_tok), timeout=15)
        assert r2.status_code == 200, r2.text
        assert isinstance(r2.json(), list)


# =====================================================
# 2. Custom Audit Checklists
# =====================================================
class TestAuditChecklists:
    @pytest.fixture(scope="class")
    def owner_global_checklist(self, owner_tok):
        body = {
            "name": "TEST_v5_global_audit",
            "store_ids": [],
            "items": [
                {"prompt": "Floor clean?", "input_type": "boolean", "required": True},
                {"prompt": "Fridge temp", "input_type": "numeric", "numeric_unit": "C", "required": True},
                {"prompt": "Manager notes", "input_type": "text", "required": False},
            ],
        }
        r = requests.post(f"{API}/audit-checklists", json=body, headers=H(owner_tok), timeout=15)
        assert r.status_code == 200, r.text
        doc = r.json()
        _CREATED_CHECKLISTS.append(doc["id"])
        return doc

    def test_create_global_as_owner(self, owner_global_checklist):
        doc = owner_global_checklist
        assert doc["name"] == "TEST_v5_global_audit"
        assert doc["store_ids"] == []
        assert len(doc["items"]) == 3
        for it in doc["items"]:
            assert it.get("id"), "item missing generated id"
            assert it["input_type"] in ("boolean", "numeric", "text")
        assert doc["created_by_role"] == "owner"

    def test_create_global_as_manager_forbidden(self, manager_tok):
        body = {
            "name": "TEST_mgr_global",
            "store_ids": [],
            "items": [{"prompt": "x", "input_type": "boolean"}],
        }
        r = requests.post(f"{API}/audit-checklists", json=body, headers=H(manager_tok), timeout=15)
        assert r.status_code == 403, r.text

    def test_create_manager_out_of_scope_store(self, manager_tok):
        body = {
            "name": "TEST_mgr_oos",
            "store_ids": ["store-not-in-scope"],
            "items": [{"prompt": "x", "input_type": "boolean"}],
        }
        r = requests.post(f"{API}/audit-checklists", json=body, headers=H(manager_tok), timeout=15)
        assert r.status_code == 403, r.text

    def test_create_manager_scoped_ok(self, manager_tok):
        body = {
            "name": "TEST_mgr_indi_audit",
            "store_ids": [INDIRANAGAR],
            "items": [
                {"prompt": "Counter wiped?", "input_type": "boolean"},
                {"prompt": "Customer count", "input_type": "numeric", "numeric_unit": "ppl"},
            ],
        }
        r = requests.post(f"{API}/audit-checklists", json=body, headers=H(manager_tok), timeout=15)
        assert r.status_code == 200, r.text
        doc = r.json()
        assert doc["store_ids"] == [INDIRANAGAR]
        assert doc["created_by_role"] == "manager"
        _CREATED_CHECKLISTS.append(doc["id"])

    def test_invalid_input_type(self, owner_tok):
        body = {
            "name": "TEST_bad_type",
            "store_ids": [],
            "items": [{"prompt": "x", "input_type": "lol"}],
        }
        r = requests.post(f"{API}/audit-checklists", json=body, headers=H(owner_tok), timeout=15)
        assert r.status_code == 422, r.text

    def test_empty_items(self, owner_tok):
        body = {"name": "TEST_empty", "store_ids": [], "items": []}
        r = requests.post(f"{API}/audit-checklists", json=body, headers=H(owner_tok), timeout=15)
        assert r.status_code == 422, r.text

    def test_manager_list_scoped(self, manager_tok, owner_global_checklist):
        r = requests.get(f"{API}/audit-checklists", headers=H(manager_tok), timeout=15)
        assert r.status_code == 200, r.text
        lst = r.json()
        assert isinstance(lst, list)
        ids = [c["id"] for c in lst]
        # owner-global should be visible to manager (empty store_ids)
        assert owner_global_checklist["id"] in ids
        # every doc must be either global or contain manager's store
        mgr_stores = {INDIRANAGAR, JPNAGAR}
        for c in lst:
            sids = c.get("store_ids", [])
            assert (not sids) or (set(sids) & mgr_stores), f"out-of-scope checklist leaked: {c}"

    def test_manager_get_out_of_scope_forbidden(self, owner_tok, manager_tok):
        # Owner creates checklist scoped to a store the manager is NOT in
        body = {
            "name": "TEST_owner_only_scope",
            "store_ids": ["store-out-of-mgr-scope"],
            "items": [{"prompt": "x", "input_type": "boolean"}],
        }
        r = requests.post(f"{API}/audit-checklists", json=body, headers=H(owner_tok), timeout=15)
        assert r.status_code == 200, r.text
        cid = r.json()["id"]
        _CREATED_CHECKLISTS.append(cid)
        r2 = requests.get(f"{API}/audit-checklists/{cid}", headers=H(manager_tok), timeout=15)
        assert r2.status_code == 403, r2.text

    def test_manager_delete_ok(self, manager_tok):
        # Create a manager-scoped checklist and delete it
        body = {
            "name": "TEST_mgr_to_delete",
            "store_ids": [INDIRANAGAR],
            "items": [{"prompt": "x", "input_type": "boolean"}],
        }
        r = requests.post(f"{API}/audit-checklists", json=body, headers=H(manager_tok), timeout=15)
        assert r.status_code == 200
        cid = r.json()["id"]
        rd = requests.delete(f"{API}/audit-checklists/{cid}", headers=H(manager_tok), timeout=15)
        assert rd.status_code == 200, rd.text
        # Confirm gone
        rg = requests.get(f"{API}/audit-checklists/{cid}", headers=H(manager_tok), timeout=15)
        assert rg.status_code == 404


# =====================================================
# 3. Audit Submission
# =====================================================
class TestAuditSubmission:
    @pytest.fixture(scope="class")
    def shared_checklist(self, owner_tok):
        body = {
            "name": "TEST_v5_submit_audit",
            "store_ids": [],
            "items": [
                {"prompt": "Floor clean?", "input_type": "boolean"},
                {"prompt": "Customer count", "input_type": "numeric", "numeric_unit": "ppl"},
            ],
        }
        r = requests.post(f"{API}/audit-checklists", json=body, headers=H(owner_tok), timeout=15)
        assert r.status_code == 200, r.text
        doc = r.json()
        _CREATED_CHECKLISTS.append(doc["id"])
        return doc

    def test_submit_valid(self, owner_tok, shared_checklist):
        body = {
            "audit_checklist_id": shared_checklist["id"],
            "store_id": INDIRANAGAR,
            "latitude": INDI_LAT,
            "longitude": INDI_LNG,
            "responses": [
                {"item_id": shared_checklist["items"][0]["id"], "value": True},
                {"item_id": shared_checklist["items"][1]["id"], "value": 42, "note": "lunch peak"},
            ],
        }
        r = requests.post(f"{API}/audit-checklists/submit", json=body, headers=H(owner_tok), timeout=15)
        assert r.status_code == 200, r.text
        doc = r.json()
        assert doc["kind"] == "standalone"
        assert doc["audit_checklist_id"] == shared_checklist["id"]
        assert doc["audit_checklist_name"] == shared_checklist["name"]
        assert doc["store_id"] == INDIRANAGAR
        assert doc["auditor_id"]
        assert doc["auditor_name"]
        assert doc["auditor_role"] == "owner"
        assert doc["created_at"]
        # Validate ISO
        datetime.fromisoformat(doc["created_at"].replace("Z", "+00:00"))

    def test_submit_manager_out_of_scope(self, manager_tok, shared_checklist):
        body = {
            "audit_checklist_id": shared_checklist["id"],
            "store_id": "store-out-of-mgr-scope",
            "latitude": INDI_LAT, "longitude": INDI_LNG,
            "responses": [],
        }
        r = requests.post(f"{API}/audit-checklists/submit", json=body, headers=H(manager_tok), timeout=15)
        assert r.status_code == 403, r.text

    def test_submit_unknown_checklist(self, owner_tok):
        body = {
            "audit_checklist_id": "nonexistent-" + uuid.uuid4().hex,
            "store_id": INDIRANAGAR,
            "latitude": INDI_LAT, "longitude": INDI_LNG,
            "responses": [],
        }
        r = requests.post(f"{API}/audit-checklists/submit", json=body, headers=H(owner_tok), timeout=15)
        assert r.status_code == 404, r.text

    def test_list_submissions_with_store_filter(self, owner_tok, shared_checklist):
        r = requests.get(
            f"{API}/audit-submissions",
            params={"store_id": INDIRANAGAR, "audit_checklist_id": shared_checklist["id"]},
            headers=H(owner_tok), timeout=15,
        )
        assert r.status_code == 200, r.text
        lst = r.json()
        assert any(s["audit_checklist_id"] == shared_checklist["id"] for s in lst), \
            f"submitted record not found: {lst}"
        for s in lst:
            assert s["store_id"] == INDIRANAGAR

    def test_manager_only_sees_own_stores(self, manager_tok):
        r = requests.get(f"{API}/audit-submissions", headers=H(manager_tok), timeout=15)
        assert r.status_code == 200, r.text
        lst = r.json()
        for s in lst:
            assert s["store_id"] in (INDIRANAGAR, JPNAGAR), f"leak: {s['store_id']}"


# =====================================================
# 4. Combined Audits Feed /api/audits/all
# =====================================================
class TestCombinedAuditsFeed:
    def test_owner_sees_both_kinds(self, owner_tok):
        r = requests.get(f"{API}/audits/all", headers=H(owner_tok), timeout=15)
        assert r.status_code == 200, r.text
        feed = r.json()
        assert isinstance(feed, list)
        kinds = {f.get("kind") for f in feed}
        # Standalone must exist (we just submitted above). reconciliation may or may not exist.
        assert "standalone" in kinds, f"no standalone item in feed kinds={kinds}"
        # Sorted desc by created_at
        ts = [f.get("created_at") for f in feed if f.get("created_at")]
        assert ts == sorted(ts, reverse=True), "feed not sorted desc by created_at"
        for f in feed:
            assert f.get("created_at"), f"missing created_at: {f}"
            assert f.get("date"), f"missing date: {f}"

    def test_manager_scoped(self, manager_tok):
        r = requests.get(f"{API}/audits/all", headers=H(manager_tok), timeout=15)
        assert r.status_code == 200, r.text
        feed = r.json()
        for f in feed:
            assert f.get("store_id") in (INDIRANAGAR, JPNAGAR), f"leak: {f}"


# =====================================================
# 5. v4 regression sanity (light)
# =====================================================
class TestV4Regression:
    def test_training_list(self, owner_tok):
        r = requests.get(f"{API}/training", headers=H(owner_tok), timeout=15)
        assert r.status_code == 200, r.text
        assert isinstance(r.json(), list)

    def test_manager_alerts(self, manager_tok):
        r = requests.get(f"{API}/manager/alerts", headers=H(manager_tok), timeout=15)
        assert r.status_code == 200, r.text
        assert isinstance(r.json(), list)

    def test_owner_managers_list(self, owner_tok):
        r = requests.get(f"{API}/owner/managers", headers=H(owner_tok), timeout=15)
        assert r.status_code == 200, r.text

    def test_analytics_export_csv(self, owner_tok):
        # Real endpoint: /manager/analytics/export with query params
        r = requests.get(
            f"{API}/manager/analytics/export",
            params={
                "checklist_id": f"cl-daily-{INDIRANAGAR}",
                "start_date": "2025-01-01",
                "end_date": "2026-12-31",
            },
            headers=H(owner_tok), timeout=15,
        )
        assert r.status_code == 200, r.text
        assert "text/csv" in r.headers.get("content-type", ""), r.headers

    def test_store_create_manager_forbidden(self, manager_tok):
        body = {"name": "TEST_mgr_store_attempt", "address": "x",
                "latitude": 12.9, "longitude": 77.6, "radius_meters": 50}
        r = requests.post(f"{API}/stores", json=body, headers=H(manager_tok), timeout=15)
        assert r.status_code == 403, r.text

    def test_staff_login_and_tasks(self, staff1_tok):
        # Staff endpoint requires an active shift first
        rs = requests.post(
            f"{API}/staff/shifts/start",
            json={"store_id": INDIRANAGAR},
            headers=H(staff1_tok), timeout=15,
        )
        # Either 200 (started) or 409 (already on shift) is acceptable
        assert rs.status_code in (200, 409), rs.text
        r = requests.get(f"{API}/staff/tasks", params={"store_id": INDIRANAGAR},
                         headers=H(staff1_tok), timeout=15)
        assert r.status_code == 200, r.text
        assert isinstance(r.json(), (list, dict))


# =====================================================
# 6. Best-effort cleanup (does not assert)
# =====================================================
def test_zz_cleanup(owner_tok):
    # Cleanup checklists
    for cid in list(_CREATED_CHECKLISTS):
        try:
            requests.delete(f"{API}/audit-checklists/{cid}", headers=H(owner_tok), timeout=10)
        except Exception:
            pass
    # NOTE: No public route to delete owner accounts — leave them; they're TEST_ prefixed.
    assert True
