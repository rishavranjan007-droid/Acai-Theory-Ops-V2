"""
QSR OpsTracker v4 backend tests — covers Modules 1-5 + regressions.

Run:
    pytest /app/backend/tests/test_qsr_v4.py -v \
      --junitxml=/app/test_reports/pytest/v4_results.xml

Notes:
- Uses EXPO public URL (or http://localhost:8001 fallback) — /api prefix.
- All test-generated rows are prefixed TEST_ for hygiene; stores are deleted post-suite.
"""
import os
import base64
from datetime import datetime, timedelta, timezone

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
STAFF1 = {"phone": "+919999900002", "pin": "1111"}  # indiranagar + jpnagar
STAFF2 = {"phone": "+919999900003", "pin": "2222"}  # jpnagar only

INDIRANAGAR = "store-indiranagar"
JPNAGAR = "store-jpnagar"
CL_INDI = f"cl-daily-{INDIRANAGAR}"
CL_JP = f"cl-daily-{JPNAGAR}"

# IST store coords (for geofence happy path)
INDI_LAT, INDI_LNG = 12.9719, 77.6412


# ---------------- shared fixtures ----------------
def _login(creds):
    r = requests.post(f"{API}/auth/login", json=creds, timeout=15)
    assert r.status_code == 200, f"login failed for {creds['phone']}: {r.status_code} {r.text}"
    return r.json()


@pytest.fixture(scope="session")
def owner_tok():
    return _login(OWNER)["access_token"]


@pytest.fixture(scope="session")
def manager_tok():
    return _login(MANAGER)["access_token"]


@pytest.fixture(scope="session")
def staff1_tok():
    return _login(STAFF1)["access_token"]


@pytest.fixture(scope="session")
def staff2_tok():
    return _login(STAFF2)["access_token"]


def H(tok):
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


@pytest.fixture(scope="session")
def disposable_store(owner_tok):
    """Create a throwaway store as OWNER, delete in teardown."""
    payload = {
        "name": "TEST_v4_store",
        "address": "test addr",
        "latitude": 12.95, "longitude": 77.60,
        "radius_meters": 50,
    }
    r = requests.post(f"{API}/stores", json=payload, headers=H(owner_tok), timeout=15)
    assert r.status_code == 200, r.text
    sid = r.json()["id"]
    yield sid
    # cleanup
    requests.post(f"{API}/stores/{sid}/delete", json={"pin": OWNER["pin"]},
                  headers=H(owner_tok), timeout=15)


# ============================================================
# Regression: Login
# ============================================================
class TestRegressionLogin:
    def test_owner_login(self):
        d = _login(OWNER)
        assert d["role"] == "owner"

    def test_manager_login(self):
        d = _login(MANAGER)
        assert d["role"] == "manager"
        assert INDIRANAGAR in d["store_ids"] and JPNAGAR in d["store_ids"]

    def test_staff1_login(self):
        d = _login(STAFF1)
        assert d["role"] == "staff"

    def test_staff2_login(self):
        d = _login(STAFF2)
        assert d["role"] == "staff"


# ============================================================
# Module 1 — RBAC Hardening
# ============================================================
class TestModule1_RBAC:
    def test_manager_cannot_create_store(self, manager_tok):
        r = requests.post(f"{API}/stores",
                          json={"name": "TEST_blocked", "latitude": 12.9, "longitude": 77.6},
                          headers=H(manager_tok), timeout=15)
        assert r.status_code == 403, r.text

    def test_owner_can_create_store(self, owner_tok):
        r = requests.post(f"{API}/stores",
                          json={"name": "TEST_owner_ok_store", "latitude": 12.9,
                                "longitude": 77.6, "radius_meters": 50},
                          headers=H(owner_tok), timeout=15)
        assert r.status_code == 200, r.text
        sid = r.json()["id"]
        # cleanup
        requests.post(f"{API}/stores/{sid}/delete", json={"pin": OWNER["pin"]},
                      headers=H(owner_tok), timeout=15)

    def test_manager_cannot_delete_store(self, manager_tok):
        r = requests.post(f"{API}/stores/{INDIRANAGAR}/delete",
                          json={"pin": MANAGER["pin"]},
                          headers=H(manager_tok), timeout=15)
        assert r.status_code == 403

    def test_owner_delete_wrong_pin_401(self, owner_tok):
        # create a throwaway store to attempt delete on
        c = requests.post(f"{API}/stores",
                          json={"name": "TEST_to_be_deleted", "latitude": 12.9,
                                "longitude": 77.6, "radius_meters": 50},
                          headers=H(owner_tok), timeout=15)
        assert c.status_code == 200
        sid = c.json()["id"]
        r = requests.post(f"{API}/stores/{sid}/delete",
                          json={"pin": "0000"},
                          headers=H(owner_tok), timeout=15)
        assert r.status_code == 401
        # now delete with correct pin
        r2 = requests.post(f"{API}/stores/{sid}/delete",
                           json={"pin": OWNER["pin"]},
                           headers=H(owner_tok), timeout=15)
        assert r2.status_code == 200
        assert r2.json()["deleted"] == sid

    def test_manager_list_stores_only_mapped(self, manager_tok):
        r = requests.get(f"{API}/stores", headers=H(manager_tok), timeout=15)
        assert r.status_code == 200
        ids = {s["id"] for s in r.json()}
        # mapped to indiranagar + jpnagar only
        assert ids.issubset({INDIRANAGAR, JPNAGAR})
        assert INDIRANAGAR in ids and JPNAGAR in ids

    def test_manager_dashboard_only_mapped(self, manager_tok):
        r = requests.get(f"{API}/manager/dashboard", headers=H(manager_tok), timeout=15)
        assert r.status_code == 200
        store_ids = {row["store"]["id"] for row in r.json()["stores"]}
        assert store_ids.issubset({INDIRANAGAR, JPNAGAR})

    def test_manager_cannot_create_staff_in_other_store(self, owner_tok, manager_tok):
        # create a store that the manager is NOT mapped to
        c = requests.post(f"{API}/stores",
                          json={"name": "TEST_other_store", "latitude": 12.92,
                                "longitude": 77.61, "radius_meters": 50},
                          headers=H(owner_tok), timeout=15)
        assert c.status_code == 200
        other_sid = c.json()["id"]
        try:
            r = requests.post(f"{API}/manager/staff",
                              json={"name": "TEST_oob_staff",
                                    "phone": "+919900000909",
                                    "pin": "9090",
                                    "designation": "Store Partner",
                                    "store_ids": [other_sid]},
                              headers=H(manager_tok), timeout=15)
            assert r.status_code == 403
        finally:
            requests.post(f"{API}/stores/{other_sid}/delete",
                          json={"pin": OWNER["pin"]},
                          headers=H(owner_tok), timeout=15)


# ============================================================
# Module 2 — Dynamic task input
# ============================================================
@pytest.fixture(scope="session")
def boolean_task(manager_tok):
    payload = {
        "checklist_id": CL_INDI,
        "title_en": "TEST_v4_boolean_task",
        "store_id": INDIRANAGAR,
        "start_time": "00:00", "end_time": "23:59",
        "mandatory_photo": False,
        "task_type": "boolean",
    }
    r = requests.post(f"{API}/manager/tasks", json=payload, headers=H(manager_tok), timeout=15)
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture(scope="session")
def numeric_task(manager_tok):
    payload = {
        "checklist_id": CL_INDI,
        "title_en": "TEST_v4_numeric_task",
        "store_id": INDIRANAGAR,
        "start_time": "00:00", "end_time": "23:59",
        "mandatory_photo": False,
        "task_type": "numeric",
        "numeric_unit": "°C",
    }
    r = requests.post(f"{API}/manager/tasks", json=payload, headers=H(manager_tok), timeout=15)
    assert r.status_code == 200, r.text
    assert r.json()["task_type"] == "numeric"
    assert r.json()["numeric_unit"] == "°C"
    return r.json()


@pytest.fixture(scope="function")
def staff1_shift_indi(staff1_tok):
    """Ensure staff1 has an active shift at indiranagar."""
    requests.post(f"{API}/staff/shifts/end", headers=H(staff1_tok), timeout=15)
    r = requests.post(f"{API}/staff/shifts/start",
                      json={"store_id": INDIRANAGAR},
                      headers=H(staff1_tok), timeout=15)
    assert r.status_code == 200
    yield r.json()
    requests.post(f"{API}/staff/shifts/end", headers=H(staff1_tok), timeout=15)


class TestModule2_DynamicTask:
    def test_create_boolean_task(self, boolean_task):
        assert boolean_task["task_type"] == "boolean"

    def test_create_numeric_task(self, numeric_task):
        assert numeric_task["task_type"] == "numeric"
        assert numeric_task["numeric_unit"] == "°C"

    def test_boolean_false_without_reason_400(self, staff1_tok, boolean_task, staff1_shift_indi):
        r = requests.post(f"{API}/staff/tasks/complete",
                          json={"task_id": boolean_task["id"],
                                "latitude": INDI_LAT, "longitude": INDI_LNG,
                                "boolean_value": False, "is_test": True},
                          headers=H(staff1_tok), timeout=15)
        assert r.status_code == 400

    def test_boolean_false_with_reason_creates_alert(self, staff1_tok, manager_tok,
                                                     boolean_task, staff1_shift_indi):
        # NOTE: is_test must be False to trigger alert per server.py:799
        r = requests.post(f"{API}/staff/tasks/complete",
                          json={"task_id": boolean_task["id"],
                                "latitude": INDI_LAT, "longitude": INDI_LNG,
                                "boolean_value": False,
                                "boolean_reason": "Fridge broken",
                                "is_test": False},
                          headers=H(staff1_tok), timeout=15)
        assert r.status_code == 200, r.text
        # alert should exist
        a = requests.get(f"{API}/manager/alerts", headers=H(manager_tok), timeout=15)
        assert a.status_code == 200
        types = [x["type"] for x in a.json()]
        assert "task_failure" in types

    def test_numeric_without_value_400(self, staff1_tok, numeric_task, staff1_shift_indi):
        r = requests.post(f"{API}/staff/tasks/complete",
                          json={"task_id": numeric_task["id"],
                                "latitude": INDI_LAT, "longitude": INDI_LNG,
                                "is_test": True},
                          headers=H(staff1_tok), timeout=15)
        assert r.status_code == 400

    def test_cross_midnight_task_ok(self, manager_tok):
        r = requests.post(f"{API}/manager/tasks",
                          json={"checklist_id": CL_INDI,
                                "title_en": "TEST_v4_cross_midnight",
                                "store_id": INDIRANAGAR,
                                "start_time": "23:00", "end_time": "01:00",
                                "mandatory_photo": False,
                                "task_type": "photo"},
                          headers=H(manager_tok), timeout=15)
        assert r.status_code == 200, r.text


# ============================================================
# Module 3 — Blind Audit & Reconciliation
# ============================================================
class TestModule3_Audit:
    def test_audit_checklist_tasks(self, manager_tok):
        r = requests.get(f"{API}/manager/audit/checklist-tasks",
                         params={"checklist_id": CL_INDI},
                         headers=H(manager_tok), timeout=15)
        assert r.status_code == 200
        data = r.json()
        assert "tasks" in data and isinstance(data["tasks"], list)
        assert len(data["tasks"]) >= 1

    def test_audit_submit(self, manager_tok):
        tasks_r = requests.get(f"{API}/manager/audit/checklist-tasks",
                               params={"checklist_id": CL_INDI},
                               headers=H(manager_tok), timeout=15)
        tasks = tasks_r.json()["tasks"][:3]
        items = [{"task_id": t["id"], "result": "ok", "note": "looks fine"} for t in tasks]
        r = requests.post(f"{API}/manager/audit/submit",
                          json={"store_id": INDIRANAGAR,
                                "checklist_id": CL_INDI,
                                "latitude": INDI_LAT, "longitude": INDI_LNG,
                                "items": items},
                          headers=H(manager_tok), timeout=15)
        assert r.status_code == 200, r.text
        doc = r.json()
        assert doc["store_id"] == INDIRANAGAR
        assert len(doc["items"]) == len(items)

    def test_list_audits_contains_recent(self, manager_tok):
        r = requests.get(f"{API}/manager/audits",
                         params={"store_id": INDIRANAGAR},
                         headers=H(manager_tok), timeout=15)
        assert r.status_code == 200
        assert isinstance(r.json(), list)
        assert len(r.json()) >= 1

    def test_reconciliation_conflict(self, manager_tok, staff1_tok, staff1_shift_indi):
        """Create a conflict: staff completes task OK, auditor marks FAIL."""
        # 1. create a fresh task to isolate
        t = requests.post(f"{API}/manager/tasks",
                          json={"checklist_id": CL_INDI,
                                "title_en": "TEST_v4_recon_task",
                                "store_id": INDIRANAGAR,
                                "start_time": "00:00", "end_time": "23:59",
                                "mandatory_photo": False,
                                "task_type": "boolean"},
                          headers=H(manager_tok), timeout=15)
        assert t.status_code == 200
        tid = t.json()["id"]
        # 2. staff completes OK (boolean=True)
        c = requests.post(f"{API}/staff/tasks/complete",
                          json={"task_id": tid,
                                "latitude": INDI_LAT, "longitude": INDI_LNG,
                                "boolean_value": True,
                                "is_test": False},
                          headers=H(staff1_tok), timeout=15)
        assert c.status_code == 200
        # 3. auditor marks FAIL on the same task
        a = requests.post(f"{API}/manager/audit/submit",
                          json={"store_id": INDIRANAGAR,
                                "checklist_id": CL_INDI,
                                "latitude": INDI_LAT, "longitude": INDI_LNG,
                                "items": [{"task_id": tid, "result": "fail",
                                           "note": "audit override"}]},
                          headers=H(manager_tok), timeout=15)
        assert a.status_code == 200
        # 4. reconciliation should mark conflict=True
        today = (datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)).strftime("%Y-%m-%d")
        r = requests.get(f"{API}/manager/reconciliation",
                         params={"store_id": INDIRANAGAR, "date": today},
                         headers=H(manager_tok), timeout=15)
        assert r.status_code == 200, r.text
        rows = r.json()["rows"]
        target = [row for row in rows if row["task_id"] == tid]
        assert target, f"task {tid} missing from reconciliation rows"
        assert target[0]["conflict"] is True, f"expected conflict=True, got {target[0]}"


# ============================================================
# Module 4 — Alerts ack + escalation + CSV export
# ============================================================
class TestModule4_Alerts:
    def test_ack_alert_in_scope(self, manager_tok):
        # find a manager-scope alert
        a = requests.get(f"{API}/manager/alerts", headers=H(manager_tok), timeout=15)
        assert a.status_code == 200
        unack = [x for x in a.json() if not x.get("acknowledged")]
        if not unack:
            pytest.skip("no unacknowledged alerts to ACK")
        aid = unack[0]["id"]
        r = requests.post(f"{API}/manager/alerts/{aid}/ack",
                          json={"note": "TEST_ack"},
                          headers=H(manager_tok), timeout=15)
        assert r.status_code == 200, r.text
        # verify
        a2 = requests.get(f"{API}/manager/alerts", headers=H(manager_tok), timeout=15)
        match = [x for x in a2.json() if x["id"] == aid]
        assert match and match[0]["acknowledged"] is True

    def test_ack_alert_out_of_scope_403(self, owner_tok, manager_tok):
        """Build an alert in a store the manager is NOT mapped to, verify 403 on ack."""
        # 1. owner creates temp store + temp staff mapped to it
        sresp = requests.post(f"{API}/stores",
                              json={"name": "TEST_v4_oob_alert_store",
                                    "latitude": 12.94, "longitude": 77.62,
                                    "radius_meters": 50},
                              headers=H(owner_tok), timeout=15)
        assert sresp.status_code == 200
        sid = sresp.json()["id"]
        cl_id = f"cl-daily-{sid}"  # auto-created by POST /stores
        staff_phone = f"+91{int(datetime.now(timezone.utc).timestamp()) % 10_000_000_000:010d}"
        try:
            # remove any leftover staff under that phone
            stf = requests.post(f"{API}/manager/staff",
                                json={"name": "TEST_oob_staff",
                                      "phone": staff_phone,
                                      "pin": "4444",
                                      "designation": "Store Partner",
                                      "store_ids": [sid]},
                                headers=H(owner_tok), timeout=15)
            if stf.status_code == 409:
                pytest.skip("residual TEST_oob staff exists; clean DB and retry")
            assert stf.status_code == 200, stf.text
            staff_tok = _login({"phone": staff_phone, "pin": "4444"})["access_token"]

            # 2. owner creates a boolean task in that store
            t = requests.post(f"{API}/manager/tasks",
                              json={"checklist_id": cl_id,
                                    "title_en": "TEST_oob_bool",
                                    "store_id": sid,
                                    "start_time": "00:00", "end_time": "23:59",
                                    "mandatory_photo": False,
                                    "task_type": "boolean"},
                              headers=H(owner_tok), timeout=15)
            assert t.status_code == 200, t.text
            tid = t.json()["id"]

            # 3. staff starts shift + completes boolean=False → fires task_failure alert
            requests.post(f"{API}/staff/shifts/start",
                          json={"store_id": sid},
                          headers=H(staff_tok), timeout=15)
            c = requests.post(f"{API}/staff/tasks/complete",
                              json={"task_id": tid,
                                    "latitude": 12.94, "longitude": 77.62,
                                    "boolean_value": False,
                                    "boolean_reason": "TEST_oob_reason",
                                    "is_test": False},
                              headers=H(staff_tok), timeout=15)
            assert c.status_code == 200, c.text

            # 4. find the new alert (as owner so we bypass scope filter)
            alerts = requests.get(f"{API}/manager/alerts",
                                  headers=H(owner_tok), timeout=15).json()
            oob = [a for a in alerts if a.get("store_id") == sid and not a.get("acknowledged")]
            assert oob, "expected alert in temp store not found"
            aid = oob[0]["id"]

            # 5. manager (not mapped to this store) attempts ack → 403
            r = requests.post(f"{API}/manager/alerts/{aid}/ack",
                              json={"note": "should fail"},
                              headers=H(manager_tok), timeout=15)
            assert r.status_code == 403, r.text
        finally:
            # teardown
            requests.post(f"{API}/staff/shifts/end", headers=H(staff_tok), timeout=15) if 'staff_tok' in locals() else None
            requests.post(f"{API}/stores/{sid}/delete",
                          json={"pin": OWNER["pin"]},
                          headers=H(owner_tok), timeout=15)

    def test_csv_export(self, manager_tok):
        today = (datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)).strftime("%Y-%m-%d")
        r = requests.get(f"{API}/manager/analytics/export",
                        params={"checklist_id": CL_INDI,
                                "start_date": today, "end_date": today},
                        headers=H(manager_tok), timeout=15)
        assert r.status_code == 200, r.text
        ctype = r.headers.get("Content-Type", "")
        assert "text/csv" in ctype, ctype
        cdisp = r.headers.get("Content-Disposition", "")
        assert "attachment" in cdisp, cdisp
        assert "filename=" in cdisp
        # header row must be the first line
        first_line = r.text.splitlines()[0]
        assert "date" in first_line and "task" in first_line

    def test_escalated_field_present(self, owner_tok):
        a = requests.get(f"{API}/manager/alerts", headers=H(owner_tok), timeout=15)
        assert a.status_code == 200
        if not a.json():
            pytest.skip("no alerts at all")
        # every alert document should carry an `escalated` field (background scanner code-path
        # doesn't crash — verify the schema is consistently populated)
        for alert in a.json():
            assert "escalated" in alert, f"alert missing escalated field: {alert}"


# ============================================================
# Module 5 — Training
# ============================================================
PDF_B64 = base64.b64encode(b"%PDF-1.4 TEST\n%%EOF").decode()


@pytest.fixture(scope="class")
def training_doc(owner_tok):
    r = requests.post(f"{API}/training",
                      json={"title": "TEST_v4_training",
                            "category": "TEST_safety",
                            "file_type": "pdf",
                            "file_base64": PDF_B64,
                            "mime": "application/pdf"},
                      headers=H(owner_tok), timeout=15)
    assert r.status_code == 200, r.text
    doc = r.json()
    yield doc
    requests.delete(f"{API}/training/{doc['id']}", headers=H(owner_tok), timeout=15)


class TestModule5_Training:
    def test_owner_create_training(self, training_doc):
        assert training_doc["file_type"] == "pdf"
        # list response should strip file_base64
        assert "file_base64" not in training_doc

    def test_list_training_strips_base64(self, owner_tok, training_doc):
        r = requests.get(f"{API}/training", headers=H(owner_tok), timeout=15)
        assert r.status_code == 200
        items = r.json()
        match = [x for x in items if x["id"] == training_doc["id"]]
        assert match
        assert "file_base64" not in match[0]

    def test_get_training_includes_base64(self, owner_tok, training_doc):
        r = requests.get(f"{API}/training/{training_doc['id']}",
                         headers=H(owner_tok), timeout=15)
        assert r.status_code == 200
        assert r.json()["file_base64"] == PDF_B64

    def test_staff_cannot_create_training(self, staff1_tok):
        r = requests.post(f"{API}/training",
                          json={"title": "TEST_staff_blocked",
                                "category": "TEST",
                                "file_type": "pdf",
                                "file_base64": PDF_B64},
                          headers=H(staff1_tok), timeout=15)
        assert r.status_code == 403

    def test_owner_delete_training(self, owner_tok):
        # create + delete inline (not using fixture so we can verify)
        c = requests.post(f"{API}/training",
                          json={"title": "TEST_to_delete",
                                "category": "TEST",
                                "file_type": "pdf",
                                "file_base64": PDF_B64},
                          headers=H(owner_tok), timeout=15)
        assert c.status_code == 200
        tid = c.json()["id"]
        d = requests.delete(f"{API}/training/{tid}", headers=H(owner_tok), timeout=15)
        assert d.status_code == 200
        # verify gone
        g = requests.get(f"{API}/training/{tid}", headers=H(owner_tok), timeout=15)
        assert g.status_code == 404


# ============================================================
# Regression — existing flows
# ============================================================
class TestRegressionFlows:
    def test_staff_shift_lifecycle(self, staff1_tok):
        requests.post(f"{API}/staff/shifts/end", headers=H(staff1_tok), timeout=15)
        s = requests.post(f"{API}/staff/shifts/start",
                          json={"store_id": INDIRANAGAR},
                          headers=H(staff1_tok), timeout=15)
        assert s.status_code == 200
        cur = requests.get(f"{API}/staff/shifts/current", headers=H(staff1_tok), timeout=15)
        assert cur.status_code == 200
        assert cur.json()["shift"] is not None
        end = requests.post(f"{API}/staff/shifts/end", headers=H(staff1_tok), timeout=15)
        assert end.status_code == 200

    def test_staff_tasks_include_task_type(self, staff1_tok):
        # start a shift first
        requests.post(f"{API}/staff/shifts/end", headers=H(staff1_tok), timeout=15)
        s = requests.post(f"{API}/staff/shifts/start",
                          json={"store_id": INDIRANAGAR},
                          headers=H(staff1_tok), timeout=15)
        assert s.status_code == 200
        try:
            r = requests.get(f"{API}/staff/tasks", headers=H(staff1_tok), timeout=15)
            assert r.status_code == 200
            tasks = r.json()["tasks"]
            assert len(tasks) >= 1
            for t in tasks:
                assert "task_type" in t
                assert t["task_type"] in ("photo", "boolean", "numeric")
        finally:
            requests.post(f"{API}/staff/shifts/end", headers=H(staff1_tok), timeout=15)

    def test_legacy_photo_task_completion(self, staff1_tok, manager_tok):
        # create a photo task
        t = requests.post(f"{API}/manager/tasks",
                          json={"checklist_id": CL_INDI,
                                "title_en": "TEST_v4_photo_legacy",
                                "store_id": INDIRANAGAR,
                                "start_time": "00:00", "end_time": "23:59",
                                "mandatory_photo": True,
                                "task_type": "photo"},
                          headers=H(manager_tok), timeout=15)
        assert t.status_code == 200
        tid = t.json()["id"]
        requests.post(f"{API}/staff/shifts/end", headers=H(staff1_tok), timeout=15)
        requests.post(f"{API}/staff/shifts/start",
                      json={"store_id": INDIRANAGAR},
                      headers=H(staff1_tok), timeout=15)
        try:
            r = requests.post(f"{API}/staff/tasks/complete",
                              json={"task_id": tid,
                                    "latitude": INDI_LAT, "longitude": INDI_LNG,
                                    "photo_base64": "ZmFrZS1waG90by1iYXNlNjQ=",
                                    "is_test": True},
                              headers=H(staff1_tok), timeout=15)
            assert r.status_code == 200, r.text
        finally:
            requests.post(f"{API}/staff/shifts/end", headers=H(staff1_tok), timeout=15)

    def test_owner_dashboard_all_stores(self, owner_tok):
        r = requests.get(f"{API}/manager/dashboard", headers=H(owner_tok), timeout=15)
        assert r.status_code == 200
        # there should be at least the two seed stores; potentially more if test stores leaked
        assert len(r.json()["stores"]) >= 2

    def test_patch_store_manager_in_scope(self, manager_tok):
        r = requests.patch(f"{API}/stores/{INDIRANAGAR}",
                          json={"address": "TEST_v4_addr"},
                          headers=H(manager_tok), timeout=15)
        assert r.status_code == 200

    def test_patch_store_manager_out_of_scope(self, owner_tok, manager_tok):
        # create temp store outside manager's scope
        c = requests.post(f"{API}/stores",
                          json={"name": "TEST_v4_oob_patch",
                                "latitude": 12.95, "longitude": 77.60,
                                "radius_meters": 50},
                          headers=H(owner_tok), timeout=15)
        assert c.status_code == 200
        sid = c.json()["id"]
        try:
            r = requests.patch(f"{API}/stores/{sid}",
                              json={"address": "should fail"},
                              headers=H(manager_tok), timeout=15)
            assert r.status_code == 403
        finally:
            requests.post(f"{API}/stores/{sid}/delete",
                          json={"pin": OWNER["pin"]},
                          headers=H(owner_tok), timeout=15)

    def test_patch_store_owner(self, owner_tok):
        r = requests.patch(f"{API}/stores/{INDIRANAGAR}",
                          json={"address": "TEST_v4_addr_owner"},
                          headers=H(owner_tok), timeout=15)
        assert r.status_code == 200
