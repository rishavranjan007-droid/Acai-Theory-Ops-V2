from fastapi import FastAPI, APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import re
import uuid
import asyncio
import logging
import math
import io
import csv
from pathlib import Path
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field
import bcrypt
import jwt
from contextlib import asynccontextmanager


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
JWT_SECRET = os.environ.get("JWT_SECRET", "qsr-opstracker-secret-key-change-in-prod")
JWT_ALG = "HS256"
JWT_EXP_HOURS = 24 * 7

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

logger = logging.getLogger("qsr")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

ROLES = ("owner", "manager", "staff")
DESIGNATIONS = ("Store Partner", "Store Manager")
TASK_TYPES = ("photo", "boolean", "numeric")
TRAINING_FILE_TYPES = ("pdf", "image", "video")
ESCALATION_MINUTES = 30  # auto-escalate to owner after this many minutes


# ============ MODELS ============
class LoginRequest(BaseModel):
    phone: str
    pin: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    name: str
    phone: str
    user_id: str
    store_ids: List[str] = []
    designation: Optional[str] = None


class StoreCreate(BaseModel):
    name: str
    address: str = ""
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    radius_meters: int = Field(50, ge=10, le=5000)


class StoreUpdate(BaseModel):
    name: Optional[str] = None
    address: Optional[str] = None
    latitude: Optional[float] = Field(None, ge=-90, le=90)
    longitude: Optional[float] = Field(None, ge=-180, le=180)
    radius_meters: Optional[int] = Field(None, ge=10, le=5000)


class TaskUpdate(BaseModel):
    title_en: Optional[str] = None
    title_local: Optional[str] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    mandatory_photo: Optional[bool] = None
    active: Optional[bool] = None
    task_type: Optional[str] = None
    numeric_unit: Optional[str] = None
    numeric_min: Optional[float] = None
    numeric_max: Optional[float] = None


class StaffUpdate(BaseModel):
    name: Optional[str] = None
    designation: Optional[str] = None
    store_ids: Optional[List[str]] = None


class ManagerUpdate(BaseModel):
    name: Optional[str] = None
    store_ids: Optional[List[str]] = None


class StoreDeleteRequest(BaseModel):
    pin: str


class ChecklistCreate(BaseModel):
    name: str
    store_id: str


class TaskCreateRequest(BaseModel):
    checklist_id: str
    title_en: str
    title_local: Optional[str] = None
    description_en: str = ""
    description_local: Optional[str] = None
    start_time: str   # "HH:MM" 24h
    end_time: str     # "HH:MM" 24h
    store_id: str
    mandatory_photo: bool = True
    task_type: str = "photo"             # "photo" | "boolean" | "numeric"
    numeric_unit: Optional[str] = None
    numeric_min: Optional[float] = None
    numeric_max: Optional[float] = None


class CompleteTaskRequest(BaseModel):
    task_id: str
    photo_base64: Optional[str] = None
    latitude: float
    longitude: float
    is_test: bool = False
    # New dynamic-input fields
    boolean_value: Optional[bool] = None       # for boolean type
    boolean_reason: Optional[str] = None       # required when boolean_value=False
    numeric_value: Optional[float] = None      # for numeric type


class ShiftStartRequest(BaseModel):
    store_id: str


class ManagerCreate(BaseModel):
    name: str
    phone: str
    pin: str
    store_ids: List[str]


class OwnerCreate(BaseModel):
    name: str
    phone: str
    pin: str


class AuditChecklistItemDef(BaseModel):
    id: Optional[str] = None
    prompt: str
    input_type: str           # "boolean" | "numeric" | "text"
    numeric_unit: Optional[str] = None
    required: bool = True


class AuditChecklistCreate(BaseModel):
    name: str
    store_ids: List[str] = []     # empty list = ALL stores (owner-only)
    items: List[AuditChecklistItemDef]


class AuditChecklistSubmit(BaseModel):
    audit_checklist_id: str
    store_id: str
    latitude: float
    longitude: float
    responses: List[Dict[str, Any]]   # [{item_id, value(bool|float|str), note?}]


class StaffCreate(BaseModel):
    name: str
    phone: str
    pin: str
    designation: str   # "Store Partner" | "Store Manager"
    store_ids: List[str]


class AuditSubmitRequest(BaseModel):
    store_id: str
    checklist_id: str
    latitude: float
    longitude: float
    items: List[Dict[str, Any]]   # [{task_id, result: "ok"|"fail", note?: str, photo_base64?: str}]


class AlertAckRequest(BaseModel):
    note: Optional[str] = None


class TrainingCreate(BaseModel):
    title: str
    category: str
    file_type: str               # "pdf" | "image" | "video"
    file_base64: Optional[str] = None  # Phasing this out
    file_url: Optional[str] = None     # New: Link to AWS S3/Cloud Storage
    mime: Optional[str] = None


# ============ HELPERS ============
PHONE_RE = re.compile(r"^\+?\d{10,15}$")
HHMM_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


def hash_pin(pin: str) -> str:
    return bcrypt.hashpw(pin.encode(), bcrypt.gensalt()).decode()


def verify_pin(pin: str, hashed: str) -> bool:
    return bcrypt.checkpw(pin.encode(), hashed.encode())


def create_token(payload: Dict[str, Any]) -> str:
    data = payload.copy()
    data["exp"] = datetime.now(timezone.utc) + timedelta(hours=JWT_EXP_HOURS)
    return jwt.encode(data, JWT_SECRET, algorithm=JWT_ALG)


def haversine_meters(lat1, lon1, lat2, lon2):
    R = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def hhmm_to_mins(s: str) -> int:
    h, m = s.split(":")
    return int(h) * 60 + int(m)


def now_ist() -> datetime:
    return datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)


def now_ist_mins() -> int:
    n = now_ist()
    return n.hour * 60 + n.minute


def in_window_mins(now_min: int, start_min: int, end_min: int) -> bool:
    if start_min <= end_min:
        return start_min <= now_min <= end_min
    return now_min >= start_min or now_min <= end_min


def window_passed(now_min: int, start_min: int, end_min: int) -> bool:
    """Has the task's window ended (today) for non-wrapping tasks? For wrapping, never returns True
    until late-night portion; we conservatively say closed after end_min on the next day chunk."""
    if start_min <= end_min:
        return now_min > end_min
    # wraps midnight: closed when we are between end_min and start_min (gap)
    return end_min < now_min < start_min


bearer = HTTPBearer(auto_error=True)


async def get_current_user(creds: HTTPAuthorizationCredentials = Depends(bearer)) -> dict:
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=[JWT_ALG])
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid token")
    user = await db.users.find_one({"id": payload.get("sub")}, {"_id": 0, "pin_hash": 0})
    if not user:
        raise HTTPException(401, "User not found")
    if "store_ids" not in user:
        legacy = user.get("store_id")
        user["store_ids"] = [legacy] if legacy else []
    return user


def require_role(*roles):
    async def dep(user: dict = Depends(get_current_user)) -> dict:
        if user["role"] not in roles:
            raise HTTPException(403, f"Requires role: {','.join(roles)}")
        return user
    return dep


async def get_active_shift(user_id: str) -> Optional[dict]:
    return await db.shifts.find_one({"user_id": user_id, "ended_at": None}, {"_id": 0})


def scope_store_ids(user: dict) -> Optional[List[str]]:
    """Return store_ids the user is allowed to see.
    Returns None for OWNER (see all). For Manager/Staff: their assigned store_ids."""
    if user["role"] == "owner":
        return None
    return user.get("store_ids", []) or []


async def store_filter_query(user: dict, base: Dict[str, Any] | None = None) -> Dict[str, Any]:
    q = dict(base or {})
    sids = scope_store_ids(user)
    if sids is not None:  # not owner
        q["store_id"] = {"$in": sids}
    return q


# ============ SEED & MIGRATION ============
async def seed_data():
    # Migrate users.store_id → store_ids
    async for u in db.users.find({"store_ids": {"$exists": False}}):
        sid = u.get("store_id")
        await db.users.update_one(
            {"id": u["id"]},
            {"$set": {"store_ids": [sid] if sid else []}, "$unset": {"store_id": ""}},
        )
    # Migrate tasks.start_hour/end_hour + time_block → start_time/end_time
    async for t in db.tasks.find({"start_hour": {"$exists": True}}):
        st = f"{int(t['start_hour']):02d}:00"
        et = f"{int(t['end_hour']):02d}:00"
        await db.tasks.update_one(
            {"id": t["id"]},
            {"$set": {"start_time": st, "end_time": et},
             "$unset": {"start_hour": "", "end_hour": "", "time_block": ""}},
        )
    # Rename title_hi -> title_local on old tasks
    async for t in db.tasks.find({"title_hi": {"$exists": True}}):
        await db.tasks.update_one(
            {"id": t["id"]},
            {"$set": {"title_local": t.get("title_hi"), "description_local": t.get("description_hi", "")},
             "$unset": {"title_hi": "", "description_hi": ""}},
        )
    # Backfill is_test on completions
    await db.completions.update_many({"is_test": {"$exists": False}}, {"$set": {"is_test": False}})
    # Backfill task_type on tasks
    await db.tasks.update_many({"task_type": {"$exists": False}}, {"$set": {"task_type": "photo"}})
    # Backfill alerts.acknowledged + escalated
    await db.alerts.update_many({"acknowledged": {"$exists": False}}, {"$set": {"acknowledged": False, "escalated": False}})

    # Idempotent backfills for legacy v2 user records
    await db.users.update_one(
        {"phone": "+919999900001"},
        {"$set": {"name": "Rajesh Manager", "role": "manager",
                  "store_ids": ["store-indiranagar", "store-jpnagar"]}},
    )
    await db.users.update_one(
        {"phone": "+919999900002"},
        {"$set": {"name": "Arun Partner", "role": "staff",
                  "designation": "Store Partner",
                  "store_ids": ["store-indiranagar", "store-jpnagar"]}},
    )
    await db.users.update_one(
        {"phone": "+919999900003"},
        {"$set": {"name": "Priya Manager", "role": "staff",
                  "designation": "Store Manager",
                  "store_ids": ["store-jpnagar"]}},
    )

    # Owner seed
    if not await db.users.find_one({"phone": "+919999900000"}):
        await db.users.insert_one({
            "id": "user-owner-1",
            "name": "Açaí Owner",
            "phone": "+919999900000",
            "pin_hash": hash_pin("9999"),
            "role": "owner",
            "store_ids": [],
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        try:
            await db.users.create_index("phone", unique=True)
        except Exception:
            pass

    if await db.users.count_documents({"role": "staff"}) == 0:
        store1 = {
            "id": "store-indiranagar",
            "name": "Indiranagar Outlet",
            "address": "100 Feet Road, Indiranagar, Bangalore",
            "latitude": 12.9719, "longitude": 77.6412, "radius_meters": 50,
        }
        store2 = {
            "id": "store-jpnagar",
            "name": "JP Nagar Central Kitchen",
            "address": "24th Main, JP Nagar 6th Phase, Bangalore",
            "latitude": 12.9082, "longitude": 77.5855, "radius_meters": 50,
        }
        existing_stores = await db.stores.count_documents({})
        if existing_stores == 0:
            await db.stores.insert_many([store1, store2])

        if not await db.users.find_one({"phone": "+919999900001"}):
            await db.users.insert_one({
                "id": "user-manager-1", "name": "Rajesh Manager", "phone": "+919999900001",
                "pin_hash": hash_pin("1234"), "role": "manager",
                "store_ids": ["store-indiranagar", "store-jpnagar"],
                "created_at": datetime.now(timezone.utc).isoformat(),
            })
        if not await db.users.find_one({"phone": "+919999900002"}):
            await db.users.insert_one({
                "id": "user-staff-1", "name": "Arun Partner", "phone": "+919999900002",
                "pin_hash": hash_pin("1111"), "role": "staff", "designation": "Store Partner",
                "store_ids": ["store-indiranagar", "store-jpnagar"],
                "created_at": datetime.now(timezone.utc).isoformat(),
            })
        if not await db.users.find_one({"phone": "+919999900003"}):
            await db.users.insert_one({
                "id": "user-staff-2", "name": "Priya Manager", "phone": "+919999900003",
                "pin_hash": hash_pin("2222"), "role": "staff", "designation": "Store Manager",
                "store_ids": ["store-jpnagar"],
                "created_at": datetime.now(timezone.utc).isoformat(),
            })

        for s_id in ["store-indiranagar", "store-jpnagar"]:
            if not await db.checklists.find_one({"store_id": s_id}):
                cl_id = f"cl-daily-{s_id}"
                await db.checklists.insert_one({
                    "id": cl_id, "name": "Daily Operations", "store_id": s_id, "active": True,
                    "created_at": datetime.now(timezone.utc).isoformat(),
                })
                tasks_seed = [
                    ("Clean prep station", "प्रेप स्टेशन साफ़ करें", "06:00", "10:00", True, "photo", None),
                    ("Check freezer temperature", "फ्रीज़र तापमान जांचें", "06:00", "10:00", False, "numeric", "°C"),
                    ("Opening cash count", "ओपनिंग कैश काउंट", "06:00", "10:00", False, "numeric", "₹"),
                    ("Is signage display ON?", "क्या साइनेज ऑन है?", "07:00", "11:00", False, "boolean", None),
                    ("Stock takeaway counter", "टेकअवे काउंटर भरें", "07:00", "11:00", False, "photo", None),
                    ("Restock condiments", "मसाले फिर से भरें", "12:00", "16:00", False, "boolean", None),
                    ("Clean restrooms", "शौचालय साफ़ करें", "13:00", "17:00", True, "photo", None),
                    ("Mop floor", "फर्श पोंछें", "21:00", "23:00", True, "photo", None),
                    ("Closing cash count", "क्लोज़िंग कैश काउंट", "22:00", "01:00", False, "numeric", "₹"),
                    ("Lock back door (Yes/No)", "पिछला दरवाज़ा बंद?", "23:00", "01:00", False, "boolean", None),
                ]
                docs = [{
                    "id": str(uuid.uuid4()),
                    "checklist_id": cl_id,
                    "title_en": t_en, "title_local": t_hi,
                    "description_en": "", "description_local": "",
                    "start_time": st, "end_time": et,
                    "store_id": s_id, "mandatory_photo": ph, "active": True,
                    "task_type": ttype,
                    "numeric_unit": unit,
                    "created_at": datetime.now(timezone.utc).isoformat(),
                } for (t_en, t_hi, st, et, ph, ttype, unit) in tasks_seed]
                await db.tasks.insert_many(docs)

    # Seed default training categories (skip if any exists)
    # No placeholder — only real uploads count.


# ============ BACKGROUND TASKS ============
async def alerts_scanner():
    """Periodic scanner: escalate manager-targeted alerts that aren't acknowledged within 30m to owner."""
    while True:
        try:
            cutoff = (datetime.now(timezone.utc) - timedelta(minutes=ESCALATION_MINUTES)).isoformat()
            pending = await db.alerts.find({
                "acknowledged": False,
                "escalated": False,
                "created_at": {"$lte": cutoff},
                "target_role": {"$in": ["manager", None]},
            }).to_list(200)
            for a in pending:
                await db.alerts.update_one(
                    {"id": a["id"]},
                    {"$set": {"escalated": True, "escalated_at": datetime.now(timezone.utc).isoformat(),
                              "target_role": "owner"}},
                )
        except Exception as e:
            logger.warning("alerts_scanner: %s", e)
        await asyncio.sleep(60)


async def overdue_detector():
    """Scan tasks whose window has ended today and not completed -> create alert (idempotent by key)."""
    while True:
        try:
            today = now_ist().strftime("%Y-%m-%d")
            tasks = await db.tasks.find({"active": True}, {"_id": 0}).to_list(2000)
            cur = now_ist_mins()
            for t in tasks:
                try:
                    s_min = hhmm_to_mins(t["start_time"])
                    e_min = hhmm_to_mins(t["end_time"])
                except Exception:
                    continue
                
                # FIXED CROSS-MIDNIGHT LOGIC
                is_overdue = False
                if s_min <= e_min:
                    is_overdue = cur > e_min
                else:
                    # Cross-midnight task: Overdue if current time is strictly after end_time but before start_time today
                    is_overdue = e_min < cur < s_min

                if is_overdue:
                    # Any completion today by anyone in this store?
                    completed = await db.completions.count_documents({
                        "task_id": t["id"],
                        "completed_at": {"$regex": f"^{today}"},
                        "is_test": {"$ne": True},
                    })
                    if completed > 0:
                        continue
                    
                    dedupe_key = f"overdue:{t['id']}:{today}"
                    exists = await db.alerts.find_one({"dedupe_key": dedupe_key})
                    if exists:
                        continue
                    
                    await db.alerts.insert_one({
                        "id": str(uuid.uuid4()),
                        "type": "task_overdue",
                        "title": "Task Window Expired",
                        "message": f"'{t['title_en']}' window ended ({t['start_time']}–{t['end_time']}) and was not completed.",
                        "store_id": t["store_id"],
                        "task_id": t["id"],
                        "dedupe_key": dedupe_key,
                        "target_role": "manager",
                        "created_at": datetime.now(timezone.utc).isoformat(),
                        "acknowledged": False,
                        "escalated": False,
                        "resolved": False,
                    })
        except Exception as e:
            logger.warning("overdue_detector: %s", e)
        await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await seed_data()
    t1 = asyncio.create_task(alerts_scanner())
    t2 = asyncio.create_task(overdue_detector())
    try:
        yield
    finally:
        t1.cancel(); t2.cancel()
        client.close()


# ============ APP ============
app = FastAPI(lifespan=lifespan, title="QSR OpsTracker API v4")
api = APIRouter(prefix="/api")


@api.get("/")
async def root():
    return {"service": "qsr-opstracker", "version": "4", "status": "ok"}


# ---------- Auth ----------
@api.post("/auth/login", response_model=TokenResponse)
async def login(req: LoginRequest):
    phone = req.phone.strip()
    if not PHONE_RE.match(phone):
        raise HTTPException(422, "Invalid phone format")
    if not re.fullmatch(r"\d{4}", req.pin):
        raise HTTPException(422, "PIN must be 4 digits")
    user = await db.users.find_one({"phone": phone}, {"_id": 0})
    if not user or not verify_pin(req.pin, user["pin_hash"]):
        raise HTTPException(401, "Invalid phone or PIN")
    token = create_token({"sub": user["id"], "role": user["role"]})
    store_ids = user.get("store_ids") or ([user["store_id"]] if user.get("store_id") else [])
    return TokenResponse(
        access_token=token, role=user["role"], name=user["name"],
        phone=user["phone"], user_id=user["id"], store_ids=store_ids,
        designation=user.get("designation"),
    )


@api.get("/auth/me")
async def me(user=Depends(get_current_user)):
    return {
        "id": user["id"], "name": user["name"], "phone": user["phone"],
        "role": user["role"], "store_ids": user.get("store_ids", []),
        "designation": user.get("designation"),
    }


# ---------- Stores ----------
@api.get("/stores")
async def list_stores(user=Depends(get_current_user)):
    if user["role"] == "owner":
        q: Dict[str, Any] = {}
    else:
        q = {"id": {"$in": user.get("store_ids", [])}}
    docs = await db.stores.find(q, {"_id": 0}).to_list(500)
    return docs


@api.post("/stores")
async def create_store(req: StoreCreate, user=Depends(require_role("owner"))):
    # OWNER ONLY (Module 1)
    doc = {
        "id": f"store-{uuid.uuid4().hex[:8]}",
        "name": req.name, "address": req.address,
        "latitude": req.latitude, "longitude": req.longitude,
        "radius_meters": req.radius_meters,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.stores.insert_one(doc)
    cl = {
        "id": f"cl-daily-{doc['id']}",
        "name": "Daily Operations", "store_id": doc["id"], "active": True,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.checklists.insert_one(cl)
    doc.pop("_id", None)
    return doc


@api.post("/stores/{store_id}/delete")
async def delete_store(store_id: str, req: StoreDeleteRequest, user=Depends(require_role("owner"))):
    # OWNER ONLY (Module 1), password-protected
    full = await db.users.find_one({"id": user["id"]})
    if not full or not verify_pin(req.pin, full["pin_hash"]):
        raise HTTPException(401, "Invalid password/PIN — deletion blocked")
    store = await db.stores.find_one({"id": store_id})
    if not store:
        raise HTTPException(404, "Store not found")
    await db.stores.delete_one({"id": store_id})
    await db.checklists.delete_many({"store_id": store_id})
    await db.tasks.delete_many({"store_id": store_id})
    await db.users.update_many({}, {"$pull": {"store_ids": store_id}})
    return {"deleted": store_id}


@api.patch("/stores/{store_id}")
async def update_store(store_id: str, req: StoreUpdate, user=Depends(require_role("owner", "manager"))):
    if user["role"] == "manager" and store_id not in user.get("store_ids", []):
        raise HTTPException(403, "Store not assigned to you")
    upd = {k: v for k, v in req.model_dump().items() if v is not None}
    if not upd:
        raise HTTPException(422, "Nothing to update")
    r = await db.stores.update_one({"id": store_id}, {"$set": upd})
    if r.matched_count == 0:
        raise HTTPException(404, "Store not found")
    doc = await db.stores.find_one({"id": store_id}, {"_id": 0})
    return doc


@api.patch("/manager/tasks/{task_id}")
async def update_task(task_id: str, req: TaskUpdate, user=Depends(require_role("owner", "manager"))):
    upd = {k: v for k, v in req.model_dump().items() if v is not None}
    if "start_time" in upd and not HHMM_RE.fullmatch(upd["start_time"]):
        raise HTTPException(422, "start_time must be HH:MM")
    if "end_time" in upd and not HHMM_RE.fullmatch(upd["end_time"]):
        raise HTTPException(422, "end_time must be HH:MM")
    if upd.get("start_time") and upd.get("end_time") and upd["start_time"] == upd["end_time"]:
        raise HTTPException(422, "start_time and end_time cannot be equal")
    if "task_type" in upd and upd["task_type"] not in TASK_TYPES:
        raise HTTPException(422, f"task_type must be one of {TASK_TYPES}")
    if not upd:
        raise HTTPException(422, "Nothing to update")
    task = await db.tasks.find_one({"id": task_id})
    if not task:
        raise HTTPException(404, "Task not found")
    if user["role"] == "manager" and task["store_id"] not in user.get("store_ids", []):
        raise HTTPException(403, "Task not in your scope")
    await db.tasks.update_one({"id": task_id}, {"$set": upd})
    return await db.tasks.find_one({"id": task_id}, {"_id": 0})


@api.patch("/manager/staff/{user_id}")
async def update_staff(user_id: str, req: StaffUpdate, user=Depends(require_role("owner", "manager"))):
    upd = {k: v for k, v in req.model_dump().items() if v is not None}
    if "designation" in upd and upd["designation"] not in DESIGNATIONS:
        raise HTTPException(422, f"Designation must be one of: {', '.join(DESIGNATIONS)}")
    if "store_ids" in upd and user["role"] == "manager":
        mgr_stores = set(user.get("store_ids", []))
        if not set(upd["store_ids"]).issubset(mgr_stores):
            raise HTTPException(403, "Cannot assign stores outside your scope")
    if not upd:
        raise HTTPException(422, "Nothing to update")
    r = await db.users.update_one({"id": user_id, "role": "staff"}, {"$set": upd})
    if r.matched_count == 0:
        raise HTTPException(404, "Staff not found")
    doc = await db.users.find_one({"id": user_id}, {"_id": 0, "pin_hash": 0})
    return doc


@api.patch("/owner/managers/{user_id}")
async def update_manager(user_id: str, req: ManagerUpdate, user=Depends(require_role("owner"))):
    upd = {k: v for k, v in req.model_dump().items() if v is not None}
    if not upd:
        raise HTTPException(422, "Nothing to update")
    r = await db.users.update_one({"id": user_id, "role": "manager"}, {"$set": upd})
    if r.matched_count == 0:
        raise HTTPException(404, "Manager not found")
    return await db.users.find_one({"id": user_id}, {"_id": 0, "pin_hash": 0})


# ---------- Staff: my stores + shifts ----------
@api.get("/staff/my-stores")
async def my_stores(user=Depends(require_role("staff"))):
    sids = user.get("store_ids", [])
    return await db.stores.find({"id": {"$in": sids}}, {"_id": 0}).to_list(50)


@api.post("/staff/shifts/start")
async def start_shift(req: ShiftStartRequest, user=Depends(require_role("staff"))):
    if req.store_id not in user.get("store_ids", []):
        raise HTTPException(403, "Store not assigned to you")
    await db.shifts.update_many(
        {"user_id": user["id"], "ended_at": None},
        {"$set": {"ended_at": datetime.now(timezone.utc).isoformat()}},
    )
    shift = {
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "store_id": req.store_id,
        "started_at": datetime.now(timezone.utc).isoformat(),
        "ended_at": None,
    }
    await db.shifts.insert_one(shift)
    shift.pop("_id", None)
    return shift


@api.post("/staff/shifts/end")
async def end_shift(user=Depends(require_role("staff"))):
    res = await db.shifts.update_many(
        {"user_id": user["id"], "ended_at": None},
        {"$set": {"ended_at": datetime.now(timezone.utc).isoformat()}},
    )
    return {"ended": res.modified_count}


@api.get("/staff/shifts/current")
async def current_shift(user=Depends(require_role("staff"))):
    s = await get_active_shift(user["id"])
    if not s:
        return {"shift": None, "store": None}
    store = await db.stores.find_one({"id": s["store_id"]}, {"_id": 0})
    return {"shift": s, "store": store}


# ---------- Staff: tasks ----------
@api.get("/staff/tasks")
async def staff_tasks(user=Depends(require_role("staff"))):
    shift = await get_active_shift(user["id"])
    if not shift:
        raise HTTPException(409, "No active shift — start a shift first")
    store_id = shift["store_id"]
    store = await db.stores.find_one({"id": store_id}, {"_id": 0})
    tasks = await db.tasks.find({"store_id": store_id, "active": True}, {"_id": 0}).to_list(500)
    today = now_ist().strftime("%Y-%m-%d")
    completions = await db.completions.find(
        {"user_id": user["id"], "store_id": store_id, "completed_at": {"$regex": f"^{today}"}},
        {"_id": 0},
    ).to_list(500)
    completed_ids = {c["task_id"] for c in completions}
    cur = now_ist_mins()
    for t in tasks:
        s_min = hhmm_to_mins(t["start_time"])
        e_min = hhmm_to_mins(t["end_time"])
        t["completed"] = t["id"] in completed_ids
        t["in_window"] = in_window_mins(cur, s_min, e_min)
        t["overdue"] = (not t["completed"]) and (not t["in_window"])
        t.setdefault("task_type", "photo")
    checklists = await db.checklists.find({"store_id": store_id, "active": True}, {"_id": 0}).to_list(50)
    return {"store": store, "tasks": tasks, "checklists": checklists, "date": today, "shift_id": shift["id"]}


@api.post("/staff/tasks/complete")
async def complete_task(req: CompleteTaskRequest, user=Depends(require_role("staff"))):
    shift = await get_active_shift(user["id"])
    if not shift:
        raise HTTPException(409, "No active shift")
    task = await db.tasks.find_one({"id": req.task_id}, {"_id": 0})
    if not task:
        raise HTTPException(404, "Task not found")
    if task["store_id"] != shift["store_id"]:
        raise HTTPException(403, "Task not in your active shift store")

    store = await db.stores.find_one({"id": task["store_id"]}, {"_id": 0})
    distance = haversine_meters(req.latitude, req.longitude, store["latitude"], store["longitude"])
    inside = distance <= store["radius_meters"]

    if not inside and not req.is_test:
        await db.alerts.insert_one({
            "id": str(uuid.uuid4()),
            "type": "geofence_bypass",
            "title": "Geofence Bypass Attempt",
            "message": f"{user['name']} tried to complete '{task['title_en']}' from {int(distance)}m away",
            "store_id": task["store_id"], "user_id": user["id"], "task_id": req.task_id,
            "target_role": "manager",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "acknowledged": False, "escalated": False, "resolved": False,
        })
        raise HTTPException(403, f"Outside store geofence ({int(distance)}m away). Move closer.")

    ttype = task.get("task_type", "photo")
    if ttype == "photo":
        if task.get("mandatory_photo") and not req.photo_base64 and not req.is_test:
            raise HTTPException(400, "Photo is mandatory for this task")
    elif ttype == "boolean":
        if req.boolean_value is None:
            raise HTTPException(400, "boolean_value required for boolean tasks")
        if req.boolean_value is False and not (req.boolean_reason and req.boolean_reason.strip()):
            raise HTTPException(400, "Reason is required when answer is No")
    elif ttype == "numeric":
        if req.numeric_value is None:
            raise HTTPException(400, "numeric_value required for numeric tasks")
        nmin = task.get("numeric_min"); nmax = task.get("numeric_max")
        if nmin is not None and req.numeric_value < float(nmin):
            raise HTTPException(422, f"Value below allowed min ({nmin})")
        if nmax is not None and req.numeric_value > float(nmax):
            raise HTTPException(422, f"Value above allowed max ({nmax})")

    s_min = hhmm_to_mins(task["start_time"])
    e_min = hhmm_to_mins(task["end_time"])
    on_time = in_window_mins(now_ist_mins(), s_min, e_min)

    completion = {
        "id": str(uuid.uuid4()),
        "task_id": req.task_id,
        "checklist_id": task.get("checklist_id"),
        "user_id": user["id"], "user_name": user["name"],
        "store_id": task["store_id"], "shift_id": shift["id"],
        "task_type": ttype,
        "photo_base64": req.photo_base64,
        "boolean_value": req.boolean_value,
        "boolean_reason": req.boolean_reason,
        "numeric_value": req.numeric_value,
        "numeric_unit": task.get("numeric_unit"),
        "latitude": req.latitude, "longitude": req.longitude,
        "inside_geofence": inside, "completed_at": datetime.now(timezone.utc).isoformat(),
        "on_time": on_time, "is_test": req.is_test,
    }
    await db.completions.insert_one(completion)

    # Module 4: Boolean=No or overdue automatic alert
    if ttype == "boolean" and req.boolean_value is False and not req.is_test:
        await db.alerts.insert_one({
            "id": str(uuid.uuid4()),
            "type": "task_failure",
            "title": "Task Marked Incomplete",
            "message": f"{user['name']}: '{task['title_en']}' → NO. Reason: {req.boolean_reason}",
            "store_id": task["store_id"],
            "user_id": user["id"], "task_id": req.task_id,
            "target_role": "manager",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "acknowledged": False, "escalated": False, "resolved": False,
        })

    completion.pop("_id", None)
    return {"status": "ok", "on_time": on_time, "completion_id": completion["id"]}


# ---------- Manager: Checklists ----------
@api.get("/manager/checklists")
async def list_checklists(store_id: Optional[str] = None, user=Depends(require_role("owner", "manager"))):
    q: Dict[str, Any] = {"active": True}
    if store_id:
        q["store_id"] = store_id
    if user["role"] == "manager":
        q["store_id"] = q.get("store_id") if "store_id" in q else None
        if store_id:
            if store_id not in user.get("store_ids", []):
                return []
        else:
            q["store_id"] = {"$in": user.get("store_ids", [])}
    return await db.checklists.find(q, {"_id": 0}).to_list(500)


@api.post("/manager/checklists")
async def create_checklist(req: ChecklistCreate, user=Depends(require_role("owner", "manager"))):
    if user["role"] == "manager" and req.store_id not in user.get("store_ids", []):
        raise HTTPException(403, "Store not in your scope")
    doc = {
        "id": str(uuid.uuid4()), "name": req.name, "store_id": req.store_id, "active": True,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.checklists.insert_one(doc)
    doc.pop("_id", None)
    return doc


# ---------- Manager: Tasks ----------
@api.post("/manager/tasks")
async def create_task(req: TaskCreateRequest, user=Depends(require_role("owner", "manager"))):
    if not HHMM_RE.fullmatch(req.start_time) or not HHMM_RE.fullmatch(req.end_time):
        raise HTTPException(422, "start_time/end_time must be HH:MM (00:00 - 23:59)")
    if req.start_time == req.end_time:
        raise HTTPException(422, "start_time and end_time cannot be equal")
    if req.task_type not in TASK_TYPES:
        raise HTTPException(422, f"task_type must be one of {TASK_TYPES}")
    if user["role"] == "manager" and req.store_id not in user.get("store_ids", []):
        raise HTTPException(403, "Store not in your scope")
    cl = await db.checklists.find_one({"id": req.checklist_id})
    if not cl:
        raise HTTPException(404, "Checklist not found")
    doc = {
        "id": str(uuid.uuid4()),
        "checklist_id": req.checklist_id,
        "title_en": req.title_en, "title_local": req.title_local or None,
        "description_en": req.description_en, "description_local": req.description_local or None,
        "start_time": req.start_time, "end_time": req.end_time,
        "store_id": req.store_id, "mandatory_photo": req.mandatory_photo, "active": True,
        "task_type": req.task_type,
        "numeric_unit": req.numeric_unit, "numeric_min": req.numeric_min, "numeric_max": req.numeric_max,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.tasks.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.get("/manager/tasks")
async def list_all_tasks(store_id: Optional[str] = None, checklist_id: Optional[str] = None,
                          user=Depends(require_role("owner", "manager"))):
    q: Dict[str, Any] = {"active": True}
    if store_id:
        q["store_id"] = store_id
    if checklist_id:
        q["checklist_id"] = checklist_id
    if user["role"] == "manager":
        scoped = user.get("store_ids", [])
        if store_id and store_id not in scoped:
            return []
        if not store_id:
            q["store_id"] = {"$in": scoped}
    return await db.tasks.find(q, {"_id": 0}).to_list(2000)


# ---------- Manager: High-level Dashboard ----------
@api.get("/manager/dashboard")
async def manager_dashboard(include_test: bool = False, user=Depends(require_role("owner", "manager"))):
    today = now_ist().strftime("%Y-%m-%d")
    if user["role"] == "owner":
        stores = await db.stores.find({}, {"_id": 0}).to_list(500)
    else:
        stores = await db.stores.find({"id": {"$in": user.get("store_ids", [])}}, {"_id": 0}).to_list(500)
    result = []
    for s in stores:
        total_tasks = await db.tasks.count_documents({"store_id": s["id"], "active": True})
        cq: Dict[str, Any] = {"store_id": s["id"], "completed_at": {"$regex": f"^{today}"}}
        if not include_test:
            cq["is_test"] = {"$ne": True}
        done_tasks = await db.completions.count_documents(cq)
        cls = await db.checklists.find({"store_id": s["id"], "active": True}, {"_id": 0}).to_list(200)
        cl_total = len(cls)
        cl_passed = 0
        for cl in cls:
            ct = await db.tasks.count_documents({"checklist_id": cl["id"], "active": True})
            if ct == 0:
                continue
            cq2 = {"checklist_id": cl["id"], "store_id": s["id"], "completed_at": {"$regex": f"^{today}"}}
            if not include_test:
                cq2["is_test"] = {"$ne": True}
            cd = await db.completions.count_documents(cq2)
            if cd >= ct:
                cl_passed += 1
        result.append({
            "store": s,
            "total_tasks": total_tasks,
            "completed_tasks": done_tasks,
            "task_completion_pct": round((done_tasks / total_tasks * 100) if total_tasks else 0, 1),
            "checklists_total": cl_total,
            "checklists_passed": cl_passed,
            "checklist_completion_pct": round((cl_passed / cl_total * 100) if cl_total else 0, 1),
        })
    return {"date": today, "stores": result}


# ---------- Manager: Store Drill-Down ----------
@api.get("/manager/store-detail/{store_id}")
async def store_detail(store_id: str, include_test: bool = False, user=Depends(require_role("owner", "manager"))):
    if user["role"] == "manager" and store_id not in user.get("store_ids", []):
        raise HTTPException(403, "Store not in your scope")
    today = now_ist().strftime("%Y-%m-%d")
    store = await db.stores.find_one({"id": store_id}, {"_id": 0})
    if not store:
        raise HTTPException(404, "Store not found")
    cls = await db.checklists.find({"store_id": store_id, "active": True}, {"_id": 0}).to_list(200)
    rows = []
    for cl in cls:
        ct = await db.tasks.count_documents({"checklist_id": cl["id"], "active": True})
        cq: Dict[str, Any] = {"checklist_id": cl["id"], "store_id": store_id, "completed_at": {"$regex": f"^{today}"}}
        if not include_test:
            cq["is_test"] = {"$ne": True}
        cd = await db.completions.count_documents(cq)
        last = await db.completions.find(
            {"checklist_id": cl["id"], "store_id": store_id, **({} if include_test else {"is_test": {"$ne": True}})},
            {"_id": 0, "completed_at": 1},
        ).sort("completed_at", -1).limit(1).to_list(1)
        last_at = last[0]["completed_at"] if last else None
        rows.append({
            "checklist": cl,
            "total_tasks": ct,
            "completed_tasks": cd,
            "completion_pct": round((cd / ct * 100) if ct else 0, 1),
            "last_interaction_at": last_at,
            "fully_passed": cd >= ct and ct > 0,
        })
    return {"store": store, "checklists": rows}


# ---------- Manager: Deep Analytics drill-down ----------
@api.get("/manager/analytics/checklist")
async def analytics_checklist(
    checklist_id: str,
    start_date: str,
    end_date: str,
    include_test: bool = False,
    user=Depends(require_role("owner", "manager")),
):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", start_date) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", end_date):
        raise HTTPException(422, "Dates must be YYYY-MM-DD")
    if start_date > end_date:
        raise HTTPException(422, "start_date must be <= end_date")
    cl = await db.checklists.find_one({"id": checklist_id}, {"_id": 0})
    if not cl:
        raise HTTPException(404, "Checklist not found")
    if user["role"] == "manager" and cl["store_id"] not in user.get("store_ids", []):
        raise HTTPException(403, "Checklist not in your scope")
    total_tasks = await db.tasks.count_documents({"checklist_id": checklist_id, "active": True})
    d1 = datetime.fromisoformat(start_date)
    d2 = datetime.fromisoformat(end_date)
    days = (d2 - d1).days + 1
    expected = total_tasks * days
    base_q: Dict[str, Any] = {
        "checklist_id": checklist_id,
        "completed_at": {"$gte": start_date, "$lte": end_date + "T99"},
    }
    if not include_test:
        base_q["is_test"] = {"$ne": True}
    completions = await db.completions.find(base_q, {"_id": 0}).to_list(50000)
    daily: Dict[str, int] = {}
    for c in completions:
        d = c["completed_at"][:10]
        daily[d] = daily.get(d, 0) + 1
    series = []
    for i in range(days):
        d = (d1 + timedelta(days=i)).strftime("%Y-%m-%d")
        cnt = daily.get(d, 0)
        # checklist 100% only if ALL tasks complete on that day
        fully = (cnt >= total_tasks) and total_tasks > 0
        series.append({
            "date": d,
            "completed": cnt,
            "expected": total_tasks,
            "pct": round((cnt / total_tasks * 100) if total_tasks else 0, 1),
            "fully_passed": fully,
        })
    return {
        "checklist": cl,
        "start_date": start_date, "end_date": end_date,
        "days": days, "expected": expected, "completed": len(completions),
        "overall_pct": round((len(completions) / expected * 100) if expected else 0, 1),
        "series": series,
    }


@api.get("/manager/analytics/checklist-day")
async def analytics_checklist_day(
    checklist_id: str,
    date: str,
    include_test: bool = False,
    user=Depends(require_role("owner", "manager")),
):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
        raise HTTPException(422, "date must be YYYY-MM-DD")
    cl = await db.checklists.find_one({"id": checklist_id}, {"_id": 0})
    if cl and user["role"] == "manager" and cl["store_id"] not in user.get("store_ids", []):
        raise HTTPException(403, "Checklist not in your scope")
    q: Dict[str, Any] = {
        "checklist_id": checklist_id,
        "completed_at": {"$regex": f"^{date}"},
    }
    if not include_test:
        q["is_test"] = {"$ne": True}
    comps = await db.completions.find(q, {"_id": 0}).sort("completed_at", 1).to_list(2000)
    task_ids = list({c["task_id"] for c in comps})
    tasks = {t["id"]: t for t in await db.tasks.find({"id": {"$in": task_ids}}, {"_id": 0}).to_list(2000)}
    rows = []
    for c in comps:
        t = tasks.get(c["task_id"], {})
        rows.append({
            "id": c["id"],
            "task_id": c["task_id"],
            "task_title": t.get("title_en", "Unknown"),
            "task_type": c.get("task_type", "photo"),
            "user_name": c.get("user_name"),
            "completed_at": c["completed_at"],
            "on_time": c.get("on_time"),
            "has_photo": bool(c.get("photo_base64")),
            "photo_base64": c.get("photo_base64"),
            "boolean_value": c.get("boolean_value"),
            "boolean_reason": c.get("boolean_reason"),
            "numeric_value": c.get("numeric_value"),
            "numeric_unit": c.get("numeric_unit"),
            "latitude": c.get("latitude"),
            "longitude": c.get("longitude"),
            "is_test": c.get("is_test", False),
        })
    return {"date": date, "checklist_id": checklist_id, "rows": rows}


@api.get("/manager/analytics/export")
async def analytics_export(
    checklist_id: str,
    start_date: str,
    end_date: str,
    include_test: bool = False,
    user=Depends(require_role("owner", "manager")),
):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", start_date) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", end_date):
        raise HTTPException(422, "Dates must be YYYY-MM-DD")
    cl = await db.checklists.find_one({"id": checklist_id}, {"_id": 0})
    if not cl:
        raise HTTPException(404, "Checklist not found")
    if user["role"] == "manager" and cl["store_id"] not in user.get("store_ids", []):
        raise HTTPException(403, "Checklist not in your scope")
    q: Dict[str, Any] = {
        "checklist_id": checklist_id,
        "completed_at": {"$gte": start_date, "$lte": end_date + "T99"},
    }
    if not include_test:
        q["is_test"] = {"$ne": True}
    comps = await db.completions.find(q, {"_id": 0}).sort("completed_at", 1).to_list(50000)
    task_ids = list({c["task_id"] for c in comps})
    tasks = {t["id"]: t for t in await db.tasks.find({"id": {"$in": task_ids}}, {"_id": 0}).to_list(2000)}
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["date", "task", "task_type", "staff", "completed_at", "on_time",
                "boolean_value", "boolean_reason", "numeric_value", "numeric_unit",
                "has_photo", "lat", "lng", "is_test"])
    for c in comps:
        t = tasks.get(c["task_id"], {})
        w.writerow([
            c["completed_at"][:10],
            t.get("title_en", ""), c.get("task_type", "photo"),
            c.get("user_name", ""),
            c["completed_at"],
            "yes" if c.get("on_time") else "no",
            c.get("boolean_value"),
            (c.get("boolean_reason") or "").replace("\n", " "),
            c.get("numeric_value"),
            c.get("numeric_unit") or "",
            "yes" if c.get("photo_base64") else "no",
            c.get("latitude"), c.get("longitude"),
            "yes" if c.get("is_test") else "no",
        ])
    csv_data = buf.getvalue()
    fname = f"{cl['name'].replace(' ', '_')}_{start_date}_to_{end_date}.csv"
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


# ---------- Manager: Alerts ----------
@api.get("/manager/alerts")
async def list_alerts(user=Depends(require_role("owner", "manager"))):
    q: Dict[str, Any] = {}
    if user["role"] == "manager":
        sids = user.get("store_ids", [])
        q["store_id"] = {"$in": sids}
        # show alerts targeted to managers OR pre-migration alerts (no target)
        q["$or"] = [{"target_role": "manager"}, {"target_role": None}, {"target_role": {"$exists": False}}]
    else:
        # owner sees all; escalated alerts highlighted
        pass
    alerts = await db.alerts.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    return alerts


@api.post("/manager/alerts/{alert_id}/ack")
async def ack_alert(alert_id: str, req: AlertAckRequest, user=Depends(require_role("owner", "manager"))):
    a = await db.alerts.find_one({"id": alert_id})
    if not a:
        raise HTTPException(404, "Alert not found")
    if user["role"] == "manager" and a.get("store_id") and a["store_id"] not in user.get("store_ids", []):
        raise HTTPException(403, "Alert not in your scope")
    await db.alerts.update_one({"id": alert_id}, {"$set": {
        "acknowledged": True,
        "acknowledged_at": datetime.now(timezone.utc).isoformat(),
        "acknowledged_by": user["id"],
        "acknowledged_by_name": user["name"],
        "ack_note": req.note,
    }})
    return {"ok": True}


# ---------- Manager: Staff Ledger ----------
@api.get("/manager/staff")
async def list_staff(user=Depends(require_role("owner", "manager"))):
    q: Dict[str, Any] = {"role": "staff"}
    if user["role"] == "manager":
        q["store_ids"] = {"$in": user.get("store_ids", [])}
    return await db.users.find(q, {"_id": 0, "pin_hash": 0}).to_list(500)


@api.post("/manager/staff")
async def create_staff(req: StaffCreate, user=Depends(require_role("owner", "manager"))):
    phone = req.phone.strip()
    if not PHONE_RE.match(phone):
        raise HTTPException(422, "Invalid phone")
    if not re.fullmatch(r"\d{4}", req.pin):
        raise HTTPException(422, "PIN must be 4 digits")
    if req.designation not in DESIGNATIONS:
        raise HTTPException(422, f"Designation must be one of: {', '.join(DESIGNATIONS)}")
    if await db.users.find_one({"phone": phone}):
        raise HTTPException(409, "Phone already registered")
    if user["role"] == "manager":
        mgr_stores = set(user.get("store_ids", []))
        if not set(req.store_ids).issubset(mgr_stores):
            raise HTTPException(403, "Can only assign to your stores")
    doc = {
        "id": f"user-staff-{uuid.uuid4().hex[:8]}",
        "name": req.name.strip(), "phone": phone,
        "pin_hash": hash_pin(req.pin),
        "role": "staff", "designation": req.designation,
        "store_ids": req.store_ids,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.users.insert_one(doc)
    doc.pop("_id", None); doc.pop("pin_hash", None)
    return doc


# ---------- Owner: Manager Ledger ----------
@api.get("/owner/managers")
async def list_managers(user=Depends(require_role("owner"))):
    return await db.users.find({"role": "manager"}, {"_id": 0, "pin_hash": 0}).to_list(500)


@api.post("/owner/managers")
async def create_manager(req: ManagerCreate, user=Depends(require_role("owner"))):
    phone = req.phone.strip()
    if not PHONE_RE.match(phone):
        raise HTTPException(422, "Invalid phone")
    if not re.fullmatch(r"\d{4}", req.pin):
        raise HTTPException(422, "PIN must be 4 digits")
    if await db.users.find_one({"phone": phone}):
        raise HTTPException(409, "Phone already registered")
    doc = {
        "id": f"user-manager-{uuid.uuid4().hex[:8]}",
        "name": req.name.strip(), "phone": phone,
        "pin_hash": hash_pin(req.pin),
        "role": "manager",
        "store_ids": req.store_ids,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.users.insert_one(doc)
    doc.pop("_id", None); doc.pop("pin_hash", None)
    return doc


# ---------- Owner: Sub-Owner / Super-User mgmt ----------
@api.get("/owner/owners")
async def list_owners(user=Depends(require_role("owner"))):
    return await db.users.find({"role": "owner"}, {"_id": 0, "pin_hash": 0}).to_list(500)


@api.post("/owner/owners")
async def create_owner(req: OwnerCreate, user=Depends(require_role("owner"))):
    phone = req.phone.strip()
    if not PHONE_RE.match(phone):
        raise HTTPException(422, "Invalid phone")
    if not re.fullmatch(r"\d{4}", req.pin):
        raise HTTPException(422, "PIN must be 4 digits")
    if await db.users.find_one({"phone": phone}):
        raise HTTPException(409, "Phone already registered")
    doc = {
        "id": f"user-owner-{uuid.uuid4().hex[:8]}",
        "name": req.name.strip(), "phone": phone,
        "pin_hash": hash_pin(req.pin),
        "role": "owner",
        "store_ids": [],
        "created_at": datetime.now(timezone.utc).isoformat(),
        "created_by": user["id"],
    }
    await db.users.insert_one(doc)
    doc.pop("_id", None); doc.pop("pin_hash", None)
    return doc


# ---------- Blind Audit ----------
@api.get("/manager/audit/checklist-tasks")
async def audit_checklist_tasks(checklist_id: str, user=Depends(require_role("owner", "manager"))):
    cl = await db.checklists.find_one({"id": checklist_id}, {"_id": 0})
    if not cl:
        raise HTTPException(404, "Checklist not found")
    if user["role"] == "manager" and cl["store_id"] not in user.get("store_ids", []):
        raise HTTPException(403, "Out of scope")
    tasks = await db.tasks.find({"checklist_id": checklist_id, "active": True}, {"_id": 0}).to_list(500)
    return {"checklist": cl, "tasks": tasks}


@api.post("/manager/audit/submit")
async def audit_submit(req: AuditSubmitRequest, user=Depends(require_role("owner", "manager"))):
    if user["role"] == "manager" and req.store_id not in user.get("store_ids", []):
        raise HTTPException(403, "Out of scope")
    store = await db.stores.find_one({"id": req.store_id}, {"_id": 0})
    if not store:
        raise HTTPException(404, "Store not found")
    distance = haversine_meters(req.latitude, req.longitude, store["latitude"], store["longitude"])
    inside = distance <= store["radius_meters"]
    # Note: we allow audit submission anywhere but flag it.
    doc = {
        "id": str(uuid.uuid4()),
        "store_id": req.store_id,
        "checklist_id": req.checklist_id,
        "auditor_id": user["id"],
        "auditor_name": user["name"],
        "auditor_role": user["role"],
        "items": req.items,
        "inside_geofence": inside,
        "distance_m": int(distance),
        "latitude": req.latitude, "longitude": req.longitude,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "date": now_ist().strftime("%Y-%m-%d"),
    }
    await db.audits.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.get("/manager/audits")
async def list_audits(store_id: Optional[str] = None, date: Optional[str] = None,
                       user=Depends(require_role("owner", "manager"))):
    q: Dict[str, Any] = {}
    if user["role"] == "manager":
        q["store_id"] = {"$in": user.get("store_ids", [])}
    if store_id:
        q["store_id"] = store_id
    if date:
        q["date"] = date
    return await db.audits.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)


@api.get("/manager/reconciliation")
async def reconciliation(store_id: str, date: str, user=Depends(require_role("owner", "manager"))):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
        raise HTTPException(422, "date must be YYYY-MM-DD")
    if user["role"] == "manager" and store_id not in user.get("store_ids", []):
        raise HTTPException(403, "Out of scope")

    tasks = await db.tasks.find({"store_id": store_id, "active": True}, {"_id": 0}).to_list(500)
    task_map = {t["id"]: t for t in tasks}

    audits = await db.audits.find({"store_id": store_id, "date": date}, {"_id": 0}).to_list(100)
    audit_items: Dict[str, Dict[str, Any]] = {}
    for a in audits:
        for it in a.get("items", []):
            tid = it.get("task_id")
            if tid:
                audit_items[tid] = {**it, "auditor_name": a.get("auditor_name")}

    comps = await db.completions.find({
        "store_id": store_id,
        "completed_at": {"$regex": f"^{date}"},
        "is_test": {"$ne": True},
    }, {"_id": 0}).to_list(2000)
    comp_map: Dict[str, Dict[str, Any]] = {}
    for c in comps:
        comp_map[c["task_id"]] = c

    rows = []
    for t in tasks:
        staff = comp_map.get(t["id"])
        audit = audit_items.get(t["id"])
        staff_status = "missing"
        staff_value: Any = None
        if staff:
            tt = staff.get("task_type", "photo")
            if tt == "boolean":
                staff_value = "yes" if staff.get("boolean_value") else "no"
                staff_status = "ok" if staff.get("boolean_value") else "fail"
            elif tt == "numeric":
                staff_value = staff.get("numeric_value")
                staff_status = "ok"
            else:
                staff_value = "completed"
                staff_status = "ok"
        audit_status = audit.get("result") if audit else "missing"
        conflict = False
        if audit and staff:
            if audit_status == "fail" and staff_status == "ok":
                conflict = True
            elif audit_status == "ok" and staff_status == "fail":
                conflict = True
        elif audit and not staff:
            conflict = True
        rows.append({
            "task_id": t["id"],
            "task_title": t["title_en"],
            "staff_status": staff_status,
            "staff_value": staff_value,
            "audit_status": audit_status,
            "audit_note": (audit or {}).get("note"),
            "auditor": (audit or {}).get("auditor_name"),
            "conflict": conflict,
        })
    return {"store_id": store_id, "date": date,
            "rows": rows, "audits": audits}


# ---------- Training Module ----------
@api.get("/training")
async def list_training(user=Depends(get_current_user)):
    items = await db.training.find({}, {"_id": 0, "file_base64": 0}).sort("created_at", -1).to_list(500)
    return items


@api.get("/training/{tid}")
async def get_training(tid: str, user=Depends(get_current_user)):
    doc = await db.training.find_one({"id": tid}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Not found")
    return doc


@api.post("/training")
async def create_training(req: TrainingCreate, user=Depends(require_role("owner", "manager"))):
    if req.file_type not in TRAINING_FILE_TYPES:
        raise HTTPException(422, f"file_type must be one of {TRAINING_FILE_TYPES}")
    if not req.title.strip() or not req.category.strip():
        raise HTTPException(422, "Title and category required")
    if not req.file_base64 and not req.file_url:
        raise HTTPException(422, "Either file data or file URL is required")
        
    doc = {
        "id": str(uuid.uuid4()),
        "title": req.title.strip(),
        "category": req.category.strip(),
        "file_type": req.file_type,
        "file_base64": req.file_base64,
        "file_url": req.file_url,
        "mime": req.mime,
        "created_by": user["id"],
        "created_by_name": user["name"],
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.training.insert_one(doc)
    out = {**doc}
    out.pop("_id", None); out.pop("file_base64", None)
    return out


@api.delete("/training/{tid}")
async def delete_training(tid: str, user=Depends(require_role("owner", "manager"))):
    r = await db.training.delete_one({"id": tid})
    if r.deleted_count == 0:
        raise HTTPException(404, "Not found")
    return {"deleted": tid}


@api.get("/training/categories/list")
async def training_categories(user=Depends(get_current_user)):
    cats = await db.training.distinct("category")
    return {"categories": sorted([c for c in cats if c])}


# ---------- Custom Audit Checklists (Module 3 standalone) ----------
@api.get("/audit-checklists")
async def list_audit_checklists(store_id: Optional[str] = None, user=Depends(require_role("owner", "manager"))):
    q: Dict[str, Any] = {}
    if user["role"] == "manager":
        # Manager sees: their store-scoped checklists + global (store_ids=[])
        q["$or"] = [{"store_ids": {"$in": user.get("store_ids", [])}}, {"store_ids": []}]
    if store_id:
        if user["role"] == "manager" and store_id not in user.get("store_ids", []):
            return []
        q2 = {"$or": [{"store_ids": store_id}, {"store_ids": []}]}
        if "$or" in q:
            q = {"$and": [q, q2]}
        else:
            q = q2
    return await db.audit_checklists.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)


@api.post("/audit-checklists")
async def create_audit_checklist(req: AuditChecklistCreate, user=Depends(require_role("owner", "manager"))):
    if not req.name.strip():
        raise HTTPException(422, "Name required")
    if not req.items:
        raise HTTPException(422, "At least one item required")
    for it in req.items:
        if it.input_type not in ("boolean", "numeric", "text"):
            raise HTTPException(422, f"input_type must be boolean|numeric|text (got '{it.input_type}')")
    if user["role"] == "manager":
        if not req.store_ids:
            raise HTTPException(403, "Manager must scope to specific store(s)")
        if not set(req.store_ids).issubset(set(user.get("store_ids", []))):
            raise HTTPException(403, "Stores not in your scope")
    doc = {
        "id": str(uuid.uuid4()),
        "name": req.name.strip(),
        "store_ids": req.store_ids,
        "items": [{
            "id": it.id or str(uuid.uuid4()),
            "prompt": it.prompt,
            "input_type": it.input_type,
            "numeric_unit": it.numeric_unit,
            "required": it.required,
        } for it in req.items],
        "created_by": user["id"],
        "created_by_name": user["name"],
        "created_by_role": user["role"],
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.audit_checklists.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.get("/audit-checklists/{cid}")
async def get_audit_checklist(cid: str, user=Depends(require_role("owner", "manager"))):
    doc = await db.audit_checklists.find_one({"id": cid}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Not found")
    if user["role"] == "manager":
        if doc.get("store_ids") and not set(doc["store_ids"]).intersection(set(user.get("store_ids", []))):
            raise HTTPException(403, "Not in scope")
    return doc


@api.delete("/audit-checklists/{cid}")
async def delete_audit_checklist(cid: str, user=Depends(require_role("owner", "manager"))):
    r = await db.audit_checklists.delete_one({"id": cid})
    if r.deleted_count == 0:
        raise HTTPException(404, "Not found")
    return {"deleted": cid}


@api.post("/audit-checklists/submit")
async def submit_audit_checklist(req: AuditChecklistSubmit, user=Depends(require_role("owner", "manager"))):
    if user["role"] == "manager" and req.store_id not in user.get("store_ids", []):
        raise HTTPException(403, "Store not in your scope")
    tpl = await db.audit_checklists.find_one({"id": req.audit_checklist_id}, {"_id": 0})
    if not tpl:
        raise HTTPException(404, "Audit checklist not found")
    store = await db.stores.find_one({"id": req.store_id}, {"_id": 0})
    if not store:
        raise HTTPException(404, "Store not found")
    distance = haversine_meters(req.latitude, req.longitude, store["latitude"], store["longitude"])
    inside = distance <= store["radius_meters"]
    doc = {
        "id": str(uuid.uuid4()),
        "kind": "standalone",
        "audit_checklist_id": req.audit_checklist_id,
        "audit_checklist_name": tpl["name"],
        "store_id": req.store_id,
        "auditor_id": user["id"],
        "auditor_name": user["name"],
        "auditor_role": user["role"],
        "responses": req.responses,
        "inside_geofence": inside,
        "distance_m": int(distance),
        "latitude": req.latitude, "longitude": req.longitude,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "date": now_ist().strftime("%Y-%m-%d"),
    }
    await db.audit_submissions.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.get("/audit-submissions")
async def list_audit_submissions(
    store_id: Optional[str] = None,
    audit_checklist_id: Optional[str] = None,
    date: Optional[str] = None,
    user=Depends(require_role("owner", "manager")),
):
    q: Dict[str, Any] = {}
    if user["role"] == "manager":
        q["store_id"] = {"$in": user.get("store_ids", [])}
    if store_id:
        q["store_id"] = store_id
    if audit_checklist_id:
        q["audit_checklist_id"] = audit_checklist_id
    if date:
        q["date"] = date
    return await db.audit_submissions.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)


@api.get("/audits/all")
async def list_all_audits(store_id: Optional[str] = None, date: Optional[str] = None,
                          user=Depends(require_role("owner", "manager"))):
    """Combined timestamped audit feed: both reconciliation audits AND standalone checklist submissions."""
    base_q: Dict[str, Any] = {}
    if user["role"] == "manager":
        base_q["store_id"] = {"$in": user.get("store_ids", [])}
    if store_id:
        base_q["store_id"] = store_id
    if date:
        base_q["date"] = date
    recon = await db.audits.find(base_q, {"_id": 0}).to_list(500)
    stand = await db.audit_submissions.find(base_q, {"_id": 0}).to_list(500)
    feed = []
    for r in recon:
        feed.append({
            "id": r["id"], "kind": "reconciliation",
            "name": "Spot Audit · " + (r.get("checklist_id") or ""),
            "store_id": r["store_id"],
            "auditor_name": r.get("auditor_name"),
            "auditor_role": r.get("auditor_role"),
            "created_at": r.get("created_at"),
            "date": r.get("date"),
            "item_count": len(r.get("items", [])),
            "inside_geofence": r.get("inside_geofence"),
        })
    for s in stand:
        feed.append({
            "id": s["id"], "kind": "standalone",
            "name": s.get("audit_checklist_name") or "Custom Audit",
            "audit_checklist_id": s.get("audit_checklist_id"),
            "store_id": s["store_id"],
            "auditor_name": s.get("auditor_name"),
            "auditor_role": s.get("auditor_role"),
            "created_at": s.get("created_at"),
            "date": s.get("date"),
            "item_count": len(s.get("responses", [])),
            "inside_geofence": s.get("inside_geofence"),
        })
    feed.sort(key=lambda x: x.get("created_at") or "", reverse=True)
    return feed


# ---------- Wipe test data (owner/manager) ----------
@api.post("/manager/wipe-test-data")
async def wipe_test_data(user=Depends(require_role("owner", "manager"))):
    res = await db.completions.delete_many({"is_test": True})
    return {"deleted": res.deleted_count}


app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True, allow_origins=["*"],
    allow_methods=["*"], allow_headers=["*"],
)
