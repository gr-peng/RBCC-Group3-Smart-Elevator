"""All internal coordinates and dimensions are in centimetres."""
from typing import NamedTuple


class Cabin(NamedTuple):
    width: int
    depth: int
    height: int
    door: int


LIFTS = {
    "compact": Cabin(110, 130, 225, 80),
    "standard": Cabin(160, 140, 230, 90),
    "large": Cabin(210, 160, 245, 110),
    "huge": Cabin(240, 220, 260, 130),
}


class Body(NamedTuple):
    hx: float
    hy: float
    corner: float  # rounded-rectangle corner radius, 25 for a circular commuter
    lane: float
    speed: int     # cm/s


BODIES = {
    "comfort": Body(25, 25, 25, 55, 95),
    "elderly": Body(25, 25, 25, 70, 65),
    "luggage": Body(25, 42.5, 0, 75, 80),   # 50x50 rider and 45x35 bag in tandem
    "wheelchair": Body(37.5, 55, 0, 85, 75),
    "stroller": Body(30, 47.5, 0, 80, 75),
    "family": Body(40, 30, 0, 80, 75),      # inseparable parent and child
    "cart": Body(32.5, 50, 0, 85, 70),
}


def body(kind, extra=0):
    b = BODIES[kind]
    return b._replace(hx=b.hx + extra / 2, lane=max(b.lane + min(10,extra/2), 2*b.hx + extra))


FPS = 15
MODEL = "Qwen/Qwen3-VL-2B-Instruct"
