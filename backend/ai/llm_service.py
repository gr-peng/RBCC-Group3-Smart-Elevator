"""Optional local Qwen. No video input, no untrusted URLs and no control authority."""
import asyncio
import base64
from concurrent.futures import ThreadPoolExecutor
import io
import json
import logging
import os
import re
from typing import Literal
from PIL import Image
from pydantic import Field
from config import MODEL
from schemas import Strict
from scenarios import scenario

log = logging.getLogger("space.ai")


class Item(Strict):
    item: Literal["model","suitcase","stroller","cart","unknown"]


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

    def generate(self, prompt, image):
        import torch
        from transformers import AutoProcessor, Qwen3VLForConditionalGeneration
        if self.state != "ready":
            self.state = "loading"
            if not torch.cuda.is_available():
                raise RuntimeError("Select a Colab GPU runtime to run Qwen")
            self.proc = AutoProcessor.from_pretrained(MODEL)
            dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
            self.model = Qwen3VLForConditionalGeneration.from_pretrained(
                MODEL, dtype=dtype, device_map={"":0}).eval()
            self.state = "ready"
        content = [{"type":"image"}] if image else []
        content.append({"type":"text","text":prompt})
        text = self.proc.apply_chat_template([{"role":"user","content":content}],
                                              tokenize=False, add_generation_prompt=True)
        inputs = self.proc(text=[text], images=[image] if image else None,
                           return_tensors="pt").to(self.model.device)
        with torch.inference_mode():
            ids = self.model.generate(**inputs, max_new_tokens=60, do_sample=False)
        return self.proc.batch_decode(ids[:,inputs.input_ids.shape[1]:],
                                      skip_special_tokens=True)[0].strip()

    async def ask(self, schema, prompt, image=None, seconds=.85):
        if not self.enabled:
            return None,"disabled"
        if self.pending is not None and not self.pending.done():
            return None,"busy"
        self.pending = self.worker.submit(self.generate,prompt,image)
        # Wait without queuing additional requests behind a slow initial download.
        try:
            timeout = float(os.getenv("SM_AI_TIMEOUT_S",str(seconds)))
            future = asyncio.wrap_future(self.pending)
            future.add_done_callback(lambda f: None if f.cancelled() else f.exception())
            done, _ = await asyncio.wait([future],timeout=timeout)
            if not done:
                return None,"timeout"
            result = done.pop().result()
            fence = re.fullmatch(r"```(?:json)?\s*(\{.*\})\s*```", result, re.I | re.S)
            payload = fence.group(1) if fence else result
            return schema.model_validate_json(payload),None
        except (ValueError,TypeError):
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
        'Return JSON only like {"text":"A busy morning at the library"}. Context '+json.dumps(context))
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


async def triage(req):
    image = sprite(req.sprite_png_base64)
    if image:
        result,reason = await qwen.ask(Item,
            'Classify the game prop. Allowed values model (fragile scale model), suitcase, '
            'stroller, cart or unknown. Return only JSON like {"item":"suitcase"}. '
            f'Estimated dimensions {req.width_cm} by {req.height_cm} cm.', image, 1.15)
    else:
        result,reason = None,"no_sprite"
    key = result.item if result else req.item
    label,kind,extra,zone = ITEMS[key]
    if req.item=="model" and key!="model":
        label,kind,extra,zone = ITEMS["model"]
        reason = "declared_fragile"
    return dict(object_label=label,footprint_class=kind,extra_clearance_cm=extra,preferred_zone=zone,
                quiet_lobby_cue="Please leave space at the side." if zone=="side" else
                "Please keep a rear corner clear.", **provenance(reason))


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
