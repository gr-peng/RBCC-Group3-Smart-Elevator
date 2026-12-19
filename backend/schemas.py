from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator
from config import LIFTS, body

Lift = Literal["compact", "standard", "large", "huge"]
Persona = Literal["comfort", "elderly", "luggage", "wheelchair", "stroller", "family", "cart"]
Rate = Annotated[float, Field(ge=0, le=1)]
Floor = Annotated[int, Field(ge=1, le=12)]
Case = Annotated[int, Field(ge=1, le=10)]
Buffer = Annotated[int, Field(ge=0, le=30)]
Name = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,48}$")]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Rider(Strict):
    id: Name
    x_cm: float
    y_cm: float
    persona: Persona = "comfort"
    compliant: bool = True
    stubborn: bool = False
    destination: Floor = 1
    group_id: Name | None = None
    extra_clearance_cm: Buffer = 0

    @property
    def xy(self):
        return self.x_cm, self.y_cm

    @property
    def shape(self):
        return body(self.persona, self.extra_clearance_cm)

    def at(self, xy):
        return self.model_copy(update={"x_cm": float(xy[0]), "y_cm": float(xy[1])})

    def wire(self, action="idle"):
        b = self.shape
        return dict(**self.model_dump(), cls="person" if self.persona in ("comfort", "elderly") else self.persona,
                    source="sim", radius_cm=round(b.hx), width_cm=2*b.hx, depth_cm=2*b.hy, action=action)


class Solve(Strict):
    lift_type: Lift = "standard"
    request_type: Persona = "comfort"
    extra_clearance_cm: Buffer = 0
    riders: list[Rider] = Field(default_factory=list, max_length=24)
    guidance_enabled: bool = True
    exit_id: Name | None = None

    @model_validator(mode="after")
    def valid_people(self):
        from solver.grid import layout_ok
        ids = {r.id for r in self.riders}
        if len(ids) != len(self.riders) or (self.exit_id and self.exit_id not in ids):
            raise ValueError("Duplicate rider id or unknown exit_id")
        if not layout_ok(LIFTS[self.lift_type], self.riders):
            raise ValueError("Riders must be inside the cabin and cannot overlap")
        return self


Mission = Literal["vienna_door_hog", "step_out_back", "fragile_delivery", "s1_no_intervention", "skip_full_onboard",
                  "truly_full_wait_next", "skip_empty_lobby", "jev_adaptive_75"]


class Scenario(Strict):
    mission: Mission | None = None
    showcase: bool = False
    scenario_id: Case | None = None
    seed: int | None = None
    lift_type: Lift | None = None
    persona: Persona | None = None
    compliance_rate: Rate = 0.75
    floor: int | None = Field(default=None, ge=8, le=12)


class Hall(Strict):
    mission: Mission | None = None
    showcase: bool = False
    pickup_extra_cm: Buffer = 0
    event: Literal["hall_request"]
    session_id: Name | None = None
    floor: int = Field(ge=2, le=12)
    direction: Literal["down"] = "down"
    request_type: Persona = "comfort"
    timestamp_ms: int | None = None
    extra_clearance_cm: Buffer = 0
    scenario_id: Case | None = None
    seed: int | None = None
    lift_type: Lift | None = None


class Pose(Strict):
    ride_step: int | None = None
    ride_event: Literal["walk", "confirm", "bump"] | None = None
    event: Literal["player_state"]
    in_cabin: bool
    x_cm: float
    y_cm: float
    yaw_rad: float = 0
    pitch_rad: float = 0
    persona: Persona | None = None
    pressed_floor: Floor | None = None


class Control(Strict):
    event: Literal["control_config"]
    input_mode: Literal["sim"] = "sim"
    guidance_enabled: bool | None = None
    compliance_rate: Rate | None = None
    lift_type: Lift | None = None
    scenario_id: Case | None = None
    seed: int | None = None


class Triage(Strict):
    width_cm: float = Field(gt=0, le=300)
    height_cm: float = Field(gt=0, le=300)
    item: Literal["unknown", "model", "suitcase", "stroller", "cart"] = "unknown"
    # Only an optional game asset, no camera, filesystem paths or URLs.
    sprite_png_base64: str | None = Field(default=None, max_length=400000)


class CabinDetect(Strict):
    image_png_base64: str = Field(min_length=32, max_length=1500000)
    lift_type: Lift = "standard"
    device_id: str | None = Field(default=None, max_length=64)
    scenario_id: str | None = Field(default=None, max_length=64)
    floor: Floor = 10


class Debrief(Strict):
    avg_spacing_cm: float = Field(ge=0, le=400)
    doorway_clear_pct: float = Field(ge=0, le=100)
    shift_cm: float = Field(default=0, ge=0, le=10000)
    boarded_first_car: bool
    baseline_spacing_cm: float | None = Field(default=None, ge=0, le=400)
    compliance_rate: Rate | None = None


EVENT = TypeAdapter(Annotated[Hall | Pose | Control, Field(discriminator="event")])
