"""Backend tests for POST /api/stores (manager-only) + auto-checklist creation.

Covers the new v2.1 manage-stores feature: a manager can create a store; a
'Daily Operations' checklist is auto-created for the new store; staff cannot
create stores.
"""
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
S1 = {"phone": "+919999900002", "pin": "1111"}


@pytest.fixture(scope="module")
def client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _login(client, creds):
    r = client.post(f"{API}/auth/login", json=creds, timeout=15)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def mgr_tok(client):
    return _login(client, MGR)


@pytest.fixture(scope="module")
def staff_tok(client):
    return _login(client, S1)


def H(tok):
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


# ---------- POST /api/stores ----------
def test_post_stores_staff_forbidden(client, staff_tok):
    payload = {
        "name": "TEST_ShouldNotCreate",
        "address": "x",
        "latitude": 12.9,
        "longitude": 77.6,
        "radius_meters": 50,
    }
    r = client.post(f"{API}/stores", json=payload, headers=H(staff_tok))
    assert r.status_code == 403, f"expected 403 got {r.status_code} {r.text}"


def test_post_stores_manager_creates_and_persists(client, mgr_tok):
    unique = f"TEST_Koramangala_{uuid.uuid4().hex[:6]}"
    payload = {
        "name": unique,
        "address": "80 Feet Road, Koramangala 4th Block",
        "latitude": 12.9351,
        "longitude": 77.6245,
        "radius_meters": 50,
    }
    r = client.post(f"{API}/stores", json=payload, headers=H(mgr_tok))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["name"] == unique
    assert body["latitude"] == pytest.approx(12.9351)
    assert body["longitude"] == pytest.approx(77.6245)
    assert body["radius_meters"] == 50
    new_id = body["id"]
    assert isinstance(new_id, str) and new_id

    # GET to verify persistence
    r2 = client.get(f"{API}/stores", headers=H(mgr_tok))
    assert r2.status_code == 200
    ids = {s["id"] for s in r2.json()}
    assert new_id in ids, f"created store {new_id} not visible in GET /stores"

    # Verify auto-created 'Daily Operations' checklist for this new store
    r3 = client.get(
        f"{API}/manager/checklists",
        params={"store_id": new_id},
        headers=H(mgr_tok),
    )
    assert r3.status_code == 200, r3.text
    cls = r3.json()
    daily = [c for c in cls if c["name"] == "Daily Operations" and c["store_id"] == new_id]
    assert len(daily) >= 1, f"no Daily Operations checklist auto-created for {new_id}: {cls}"


def test_post_stores_no_range_validation_backend(client, mgr_tok):
    """Backend currently does NOT range-validate lat/lng — verify it accepts an
    out-of-range value (frontend handles client-side validation)."""
    unique = f"TEST_OOR_{uuid.uuid4().hex[:6]}"
    payload = {
        "name": unique,
        "address": "noop",
        "latitude": 200.0,  # invalid geographically
        "longitude": 77.0,
        "radius_meters": 50,
    }
    r = client.post(f"{API}/stores", json=payload, headers=H(mgr_tok))
    # Per review_request: this should be accepted (no backend range guard)
    assert r.status_code == 200, f"expected 200 got {r.status_code} {r.text}"
    body = r.json()
    assert body["latitude"] == 200.0
