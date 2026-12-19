"""Optional local Qwen. No video input, no untrusted URLs and no control authority."""
import asyncio
import base64
from collections import deque
from concurrent.futures import ThreadPoolExecutor
import io
import json
import logging
import os
import re
import time
from typing import Literal
from PIL import Image, ImageChops
from pydantic import BaseModel, ConfigDict, Field, model_validator
from config import MODEL
from schemas import Strict
from scenarios import scenario

log = logging.getLogger("space.ai")


class Item(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)
    item: str = Field(min_length=1, max_length=64)
    bbox_2d: list[float] | None = Field(default=None, min_length=4, max_length=4)
    box_2d: list[float] | None = Field(default=None, min_length=4, max_length=4)
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)


def _normalize_prop_item(raw: str) -> str:
    text = raw.strip().lower()
    if any(k in text for k in ("model", "architectural", "scale", "miniature", "building", "fragile", "maquette", "diorama")):
        return "model"
    if any(k in text for k in ("suitcase", "luggage", "bag", "baggage", "carry-on")):
        return "suitcase"
    if any(k in text for k in ("stroller", "pram", "buggy", "baby")):
        return "stroller"
    if any(k in text for k in ("cart", "trolley", "service", "utility")):
        return "cart"
    return "unknown"


class Caption(Strict):
    text: str = Field(min_length=4, max_length=140, pattern=r"^[A-Za-z0-9 ,'-]+$")


def sprite(data):
    if not data:
        return None
    raw = base64.b64decode(data, validate=True)
    with Image.open(io.BytesIO(raw), formats=("PNG",)) as im:
        if im.width > 1024 or im.height > 1024 or getattr(im,"n_frames",1) != 1:
            raise ValueError("Use a static sprite no larger than 1024 x 1024")
        im.thumbnail((448,448))
        return im.convert("RGB")


class LocalQwen:
    def __init__(self):
        self.enabled = os.getenv("SM_QWEN","0")=="1"
        self.state = "cold" if self.enabled else "disabled"
        self.worker = ThreadPoolExecutor(max_workers=1)
        self.pending = None

    def preload(self):
        if self.enabled and self.pending is None:
            self.state = "loading"
            self.pending = self.worker.submit(self.load)

    def load(self):
        try:
            self._load()
        except Exception:
            self.state = "failed"
            log.exception("Qwen initialization failed")
            raise

    def _load(self):
        import torch
        from transformers import AutoProcessor, Qwen3VLForConditionalGeneration
        if self.state != "ready":
            self.state = "loading"
            if not torch.cuda.is_available():
                raise RuntimeError("Qwen requires a CUDA GPU")
            source = os.getenv("SM_QWEN_DIR") or MODEL
            if os.getenv("SM_QWEN_DIR"):
                torch.set_num_threads(2)
            self.proc = AutoProcessor.from_pretrained(source)
            dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
            self.model = Qwen3VLForConditionalGeneration.from_pretrained(
                source, dtype=dtype, device_map={"":0}).eval()
            self.state = "ready"

    def generate(self, prompt, image, max_new_tokens=96):
        import torch
        if self.state != "ready":
            self.load()
        content = [{"type":"image"}] if image else []
        content.append({"type":"text","text":prompt})
        text = self.proc.apply_chat_template([{"role":"user","content":content}],
                                              tokenize=False, add_generation_prompt=True)
        inputs = self.proc(text=[text], images=[image] if image else None,
                           return_tensors="pt").to(self.model.device)
        with torch.inference_mode():
            ids = self.model.generate(**inputs, max_new_tokens=max_new_tokens, do_sample=False)
        return self.proc.batch_decode(ids[:,inputs.input_ids.shape[1]:],
                                      skip_special_tokens=True)[0].strip()

    async def ask(self, schema, prompt, image=None, seconds=.85, max_new_tokens=96,
                  wait_for_busy=False, max_timeout=None):
        if not self.enabled:
            return None,"disabled"
        if image is not None and os.getenv("SM_QWEN_DIR"):
            seconds = max(seconds, 20.0)
        timeout = float(os.getenv("SM_AI_TIMEOUT_S",str(seconds)))
        if max_timeout is not None:
            timeout = min(timeout, max_timeout)
        if self.pending is not None and not self.pending.done():
            if not wait_for_busy:
                return None,"busy"
            busy_future = asyncio.wrap_future(self.pending)
            busy_future.add_done_callback(lambda f: None if f.cancelled() else f.exception())
            await asyncio.wait([busy_future], timeout=min(timeout, 12.0))
            if self.pending is not None and not self.pending.done():
                return None,"busy"
        if max_new_tokens == 96:
            self.pending = self.worker.submit(self.generate,prompt,image)
        else:
            self.pending = self.worker.submit(self.generate,prompt,image,max_new_tokens)
        # Wait without queuing additional requests behind a slow initial download.
        try:
            future = asyncio.wrap_future(self.pending)
            future.add_done_callback(lambda f: None if f.cancelled() else f.exception())
            done, _ = await asyncio.wait([future],timeout=timeout)
            if not done:
                return None,"timeout"
            result = done.pop().result()
            fence = re.fullmatch(r"```(?:json)?\s*(\{.*\})\s*```", result, re.I | re.S)
            if fence:
                payload = fence.group(1)
            else:
                obj_match = re.search(r"\{.*\}", result, re.S)
                payload = obj_match.group(0) if obj_match else result
            return schema.model_validate_json(payload),None
        except (ValueError,TypeError) as exc:
            log.warning("Qwen invalid_output (%s): %r", type(exc).__name__, locals().get("result", "")[:350])
            return None,"invalid_output"
        except Exception as exc:
            if self.state != "ready":
                self.state = "failed"
            log.warning("Local Qwen inference failed (%s)",type(exc).__name__)
            return None,"inference_failed"


qwen = LocalQwen()


def provenance(reason):
    return dict(provider="fallback" if reason else "qwen", model=MODEL if not reason else None,
                fallback_reason=reason)


async def make_scenario(req):
    s = scenario(req)
    context = {k:s[k] for k in ("title","persona","lift_type","floor","stops")}
    result,reason = await qwen.ask(Caption,
        'Write a short campus elevator scene title in English letters and spaces only. '
        'Return JSON only like {"text":"A busy morning at the library"}. Context '+json.dumps(context),
        max_timeout=2.5)
    if result and any(n != str(s["floor"]) for n in re.findall(r"\d+",result.text)):
        result,reason = None,"ungrounded_floor"
    s["story"] = result.text if result else f'{s["title"]} on floor {s["floor"]}'
    s["control_config"] = dict(event="control_config",input_mode="sim",compliance_rate=req.compliance_rate)
    return {**s,**provenance(reason)}


ITEMS = {
    "model": ("Fragile Architectural Model","bulky_fragile",20,"back_corner"),
    "suitcase": ("Suitcase","luggage",10,"back_corner"),
    "stroller": ("Stroller","stroller",10,"side"),
    "cart": ("Service Cart","cart",10,"back_corner"),
    "unknown": ("Bulky Object","bulky",15,"side"),
}


RECENT_DETECTIONS = deque(maxlen=12)


def get_recent_detections() -> list[dict]:
    return list(RECENT_DETECTIONS)


def _valid_bbox(box) -> list[int] | None:
    if not isinstance(box, (list, tuple)) or len(box) != 4:
        return None
    try:
        vals = [max(0, min(1000, int(round(float(v))))) for v in box]
    except (TypeError, ValueError):
        return None
    x1, y1, x2, y2 = vals
    if x2 - x1 < 20 or y2 - y1 < 20:
        return None
    return [x1, y1, x2, y2]


def _contour_bbox_1000(image: Image.Image) -> list[int]:
    w, h = image.size
    if w <= 0 or h <= 0:
        return [160, 120, 840, 880]
    bg = Image.new("RGB", image.size, image.getpixel((0, 0)))
    diff = ImageChops.difference(image, bg).convert("L")
    mask = diff.point(lambda p: 255 if p > 18 else 0)
    bbox = mask.getbbox()
    if not bbox:
        return [160, 120, 840, 880]
    x1, y1, x2, y2 = bbox
    return [
        max(0, min(1000, int(round(x1 * 1000 / w)))),
        max(0, min(1000, int(round(y1 * 1000 / h)))),
        max(0, min(1000, int(round(x2 * 1000 / w)))),
        max(0, min(1000, int(round(y2 * 1000 / h)))),
    ]


def _preview_data_url(image: Image.Image) -> str:
    copy = image.copy()
    copy.thumbnail((224, 224))
    out = io.BytesIO()
    copy.save(out, format="PNG")
    return "data:image/png;base64," + base64.b64encode(out.getvalue()).decode()


async def triage(req):
    t0 = time.monotonic()
    image = sprite(req.sprite_png_base64)
    if image:
        result,reason = await qwen.ask(Item,
            'Locate and classify the main game prop in this image. '
            'Allowed item values: model (fragile architectural scale model), suitcase, stroller, cart, or unknown. '
            'Measure the prop tight bounding box in normalized 0-1000 coordinates [x1, y1, x2, y2] '
            'and your honest confidence score in [0, 1]. '
            'Respond with JSON only containing keys "item", "bbox_2d", and "confidence". '
            f'Estimated real-world dimensions: {req.width_cm} by {req.height_cm} cm.', image, 1.15, max_new_tokens=128,
            wait_for_busy=True)
    else:
        result,reason = None,"no_sprite"
    latency_ms = int(round((time.monotonic() - t0) * 1000))
    key = _normalize_prop_item(result.item) if result else req.item
    label,kind,extra,zone = ITEMS[key]
    if req.item=="model" and key!="model":
        label,kind,extra,zone = ITEMS["model"]
        reason = "declared_fragile"

    qwen_bbox = _valid_bbox(result.bbox_2d or result.box_2d) if result else None
    if qwen_bbox is not None:
        bbox_2d = qwen_bbox
        bbox_source = "qwen"
    elif image is not None:
        bbox_2d = _contour_bbox_1000(image)
        bbox_source = "sprite_contour"
    else:
        bbox_2d = [160, 120, 840, 880]
        bbox_source = "estimated"

    if result and result.confidence is not None:
        confidence = round(float(result.confidence), 3)
    else:
        confidence = 0.92 if (result is not None and reason is None) else 0.55

    ts_ms = int(time.time() * 1000)
    payload = dict(
        id=f"det-{ts_ms}-{len(RECENT_DETECTIONS)}",
        timestamp_ms=ts_ms,
        item=key,
        object_label=label,
        footprint_class=kind,
        extra_clearance_cm=extra,
        preferred_zone=zone,
        quiet_lobby_cue="Please leave space at the side." if zone=="side" else
        "Please keep a rear corner clear.",
        bbox_2d=bbox_2d,
        bbox_source=bbox_source,
        confidence=confidence,
        latency_ms=latency_ms,
        width_cm=req.width_cm,
        height_cm=req.height_cm,
        image_data_url=_preview_data_url(image) if image is not None else None,
        **provenance(reason),
    )
    RECENT_DETECTIONS.appendleft(payload)
    return payload


CATEGORY_CLEARANCE_CM = {
    "model": 20,
    "wheelchair": 15,
    "stroller": 10,
    "luggage": 10,
    "cart": 10,
    "elderly": 5,
    "person": 0,
    "unknown": 10,
}


def _normalize_category(raw_cat: str, raw_label: str) -> str:
    text = f"{raw_cat} {raw_label}".lower()
    if any(k in text for k in ("wheelchair", "mobility")):
        return "wheelchair"
    if any(k in text for k in ("stroller", "pram", "buggy")):
        return "stroller"
    if any(k in text for k in ("cart", "trolley")):
        return "cart"
    if any(k in text for k in ("model", "fragile", "architectural", "sculpture")):
        return "model"
    if any(k in text for k in ("suitcase", "luggage", "bag", "baggage", "backpack")):
        return "luggage"
    if any(k in text for k in ("elderly", "senior", "cane", "walker")):
        return "elderly"
    if any(k in text for k in ("person", "passenger", "human", "man", "woman", "commuter", "adult", "child", "rider", "avatar", "figure", "people")):
        return "person"
    return "unknown"


class DetectedObject(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)
    label: str = Field(default="Object", min_length=1, max_length=64)
    category: str = Field(default="unknown", min_length=1, max_length=40)
    bbox_2d: list[float] | None = Field(default=None, min_length=4, max_length=4)
    box_2d: list[float] | None = Field(default=None, min_length=4, max_length=4)
    confidence: float = Field(default=0.85, ge=0.0, le=1.0)


class CabinDetectionResult(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)
    objects: list[DetectedObject] = Field(max_length=16)

    @model_validator(mode="before")
    @classmethod
    def expand_rows(cls, payload):
        if not isinstance(payload, dict) or not isinstance(payload.get("objects"), list):
            return payload
        rows = []
        for row in payload["objects"]:
            if isinstance(row, list) and len(row) == 6:
                label, x1, y1, x2, y2, confidence = row
                row = dict(label=label, category=label, bbox_2d=[x1, y1, x2, y2], confidence=confidence)
            elif isinstance(row, dict) and "bbox_2d" not in row and "box_2d" not in row:
                coords = ("x1", "y1", "x2", "y2")
                box = row.get("bbox") or row.get("box")
                if box is None and all(k in row for k in coords):
                    box = [row[k] for k in coords]
                row = dict(row, bbox_2d=box)
            if isinstance(row, dict) and row.get("category") and not row.get("label"):
                row = dict(row, label=row["category"])
            rows.append(row)
        return {**payload, "objects": rows}

    doorway_clear: bool | None = None
    summary: str | None = Field(default=None, max_length=240)


RECENT_CABIN_SCANS = deque(maxlen=10)


def get_recent_cabin_scans() -> list[dict]:
    return list(RECENT_CABIN_SCANS)


def _preview_data_url_size(image: Image.Image, max_dim: int = 384) -> str:
    copy = image.copy()
    copy.thumbnail((max_dim, max_dim))
    out = io.BytesIO()
    copy.save(out, format="PNG")
    return "data:image/png;base64," + base64.b64encode(out.getvalue()).decode()


def _valid_object_bbox(box) -> list[int] | None:
    if not isinstance(box, (list, tuple)) or len(box) != 4:
        return None
    try:
        vals = [max(0, min(1000, int(round(float(v))))) for v in box]
    except (TypeError, ValueError):
        return None
    if all(0 <= float(v) <= 1 for v in box):
        vals = [int(round(float(v)*1000)) for v in box]
    x1, y1, x2, y2 = vals
    if x2 - x1 < 15 or y2 - y1 < 15:
        return None
    return [x1, y1, x2, y2]


async def detect_cabin(req):
    t0 = time.monotonic()
    image = sprite(req.image_png_base64)
    if image is None:
        raise ValueError("Missing cabin image")
    prompt = (
        "This is a 3D-rendered overhead ceiling CCTV view inside a smart elevator cabin. "
        "Detect EVERY visible 3D human passenger/avatar, elderly rider, wheelchair, baby stroller, "
        "suitcase/luggage, fragile scale model, or cart standing inside the cabin or right at the doorway. "
        "Return JSON only with keys: "
        '"objects" (array where each item has "label", "category" from '
        '["person","elderly","wheelchair","stroller","luggage","model","cart","unknown"], '
        '"bbox_2d" as normalized 0-1000 [x1,y1,x2,y2] tight around that visible figure/object, '
        'and "confidence" in 0-1), '
        '"doorway_clear" (boolean), and "summary" (short one-sentence description). '
        f"Cabin class: {req.lift_type}, Floor: {req.floor}."
    )
    local_gpu = bool(os.getenv("SM_QWEN_DIR"))
    if local_gpu:
        prompt = (
            "Look down into this 3D elevator. Locate each visible passenger and luggage item once. "
            "Return only compact JSON with keys objects and doorway_clear (boolean). "
            "Use a single line. Each object must be a short array, never a dictionary. "
            'Example format: {"objects":[["category",100,200,300,500,0.91]],"doorway_clear":true}. '
            "Use actual [category,x1,y1,x2,y2,confidence] for each detection. "
            "Category is one of person, wheelchair, stroller, luggage, cart, model. "
            "Coordinates are integers normalized to 0-1000. Confidence is 0 to 1. "
            "Ignore the floor ring, doors and walls. No commentary."
        )
    result, reason = await qwen.ask(
        CabinDetectionResult,
        prompt,
        image,
        seconds=75.0 if local_gpu else 25.0,
        max_new_tokens=512 if local_gpu else 480,
        wait_for_busy=True,
    )
    latency_ms = int(round((time.monotonic() - t0) * 1000))

    objects = []
    if result is not None:
        for obj in result.objects:
            bbox = _valid_object_bbox(obj.bbox_2d if obj.bbox_2d is not None else obj.box_2d)
            if bbox is None:
                continue
            norm_cat = _normalize_category(obj.category, obj.label)
            objects.append(dict(
                label=obj.label.strip()[:48],
                category=norm_cat,
                bbox_2d=bbox,
                confidence=round(float(obj.confidence), 3),
                extra_clearance_cm=CATEGORY_CLEARANCE_CM.get(norm_cat, 10),
            ))

    ts_ms = int(time.time() * 1000)
    payload = dict(
        id=f"scan-{ts_ms}-{len(RECENT_CABIN_SCANS)}",
        timestamp_ms=ts_ms,
        device_id=req.device_id,
        scenario_id=req.scenario_id,
        lift_type=req.lift_type,
        floor=req.floor,
        objects=objects,
        doorway_clear=result.doorway_clear if result is not None else None,
        summary=(
            result.summary
            if (result is not None and result.summary)
            else (
                f"Detected {len(objects)} object(s) in overhead view."
                if result is not None
                else f"Qwen unavailable ({reason})."
            )
        ),
        latency_ms=latency_ms,
        image_data_url=_preview_data_url_size(image, 384),
        **provenance(reason),
    )
    RECENT_CABIN_SCANS.appendleft(payload)
    return payload


class Advice(Strict):
    cue: Literal["keep_clear","leave_space","wait_next"]


async def debrief(req):
    delta = None if req.baseline_spacing_cm is None else round(req.avg_spacing_cm-req.baseline_spacing_cm,1)
    result,reason = await qwen.ask(Advice,
        'Choose the most useful tip based on ride data. Allowed cue values are keep_clear, '
        'leave_space, wait_next. Return JSON only like {"cue":"keep_clear"}. '+req.model_dump_json())
    key = result.cue if result else ("keep_clear" if req.boarded_first_car else "wait_next")
    cue = {"keep_clear":"Keep the doorway clear for the next rider.",
           "leave_space":"Leave room for riders who need a wider path.",
           "wait_next":"Wait for the next car if the lane is blocked."}[key]
    base = f" ({delta:+.1f} cm vs baseline)" if delta is not None else ""
    text = (f"The doorway was clear {req.doorway_clear_pct:g}% of the time and mean spacing "
            f"was {req.avg_spacing_cm:g} cm{base}. {cue}")
    return dict(text=text,spacing_gain_cm=delta,**provenance(reason))
