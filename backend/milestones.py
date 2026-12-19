"""Reproducible team demos. Floor coordinates and clearances are in cm."""
from math import floor

from config import LIFTS
from interactive_rides import RIDES
from schemas import Rider, Solve
from solver.engine import solve


# Keep v1 case numbers for older clients. A mission selects the exact route.
ROUTES = {
    "vienna_door_hog": (2, "large", "S1", "Make room for a wheelchair"),
    **{key: (r['case'], r['lift'], "S1", r['name']) for key, r in RIDES.items()},
    "s1_no_intervention": (1, "standard", "S1", "Clear entrance · no intervention"),
    "skip_full_onboard": (10, "standard", "S2.1", "Full car · preserve the exit"),
    "truly_full_wait_next": (10, "compact", "S2.1", "Full car · wait for the next lift"),
    "skip_empty_lobby": (1, "standard", "S2.2", "Caller left · cancel the pickup"),
    "jev_adaptive_75": (5, "huge", "S3", "JEV · two competing requests"),
}


def preset(opts):
    name = opts.mission
    case, lift, tag, title = ROUTES[name]
    if (opts.showcase or opts.floor not in (None, 10) or opts.persona not in (None, "comfort")
            or opts.lift_type not in (None, lift) or opts.scenario_id not in (None, case)):
        raise ValueError("This milestone requires its preset lift, commuter and F10 start")
    seed = opts.seed if opts.seed is not None else 42
    riders, stops, spawn = [], [], None

    def add(x, y, kind="comfort", dest=1):
        riders.append(Rider(id=f"npc_{len(riders)+1}", x_cm=x, y_cm=y, persona=kind, destination=dest))

    def stop(level, kind, *boarding):
        stops.append(dict(floor=level, kind=kind, boarding=list(boarding),
                          exiting=[r.id for r in riders if r.destination == level]))

    if name in RIDES:
        for actor in RIDES[name]['cast']:
            if not actor.get('joins'):
                add(*actor['at'], actor['kind'], actor['dest'])
        stop(8, "trapped_exit")
        stop(5, "pickup", "stroller" if name == 'step_out_back' else "luggage")
    elif name == "vienna_door_hog":
        add(40, 115, "luggage")
        add(100, 50)
        add(165, 95)
        stop(8, "pickup", "wheelchair")
    elif name == "s1_no_intervention":
        add(25, 110)
        add(135, 110)
    elif name == "truly_full_wait_next":
        for y in (25, 90):
            for x in (25, 85):
                add(x, y)
    elif name == "skip_full_onboard":
        spawn = [80, 105]
        for x in (25, 80, 135):
            add(x, 35, dest=5 if x == 80 else 1)
            if x != 80:
                add(x, 105)
        stop(8, "skip_full", "comfort")
        stop(5, "trapped_exit")
    elif name == "skip_empty_lobby":
        spawn = [52, 105]
        add(115, 90)
        add(40, 50)
        stop(8, "skip_empty_lobby")
    elif name == "jev_adaptive_75":
        spawn = [140, 180]
        add(30, 25)
        add(30, 80)
        add(30, 165, "luggage")
        add(85, 180)
        add(210, 180)
        add(120, 60)
        stop(8, "jev_adaptive", "luggage")
        stop(5, "jev_adaptive", "wheelchair")

    # Validate the combined layout, including the player in onboard scenarios.
    player = [Rider(id="player", x_cm=spawn[0], y_cm=spawn[1])] if spawn else []
    Solve(lift_type=lift, riders=riders + player)
    hall = dict(event="hall_request", floor=10, direction="down", request_type="comfort",
                mission=name, seed=seed, scenario_id=case, lift_type=lift)
    return dict(scenario_id=case, mission=name, milestone_tag=tag, title=title,
                lift_type=lift, cabin_cm=LIFTS[lift]._asdict(), floor=10, seed=seed,
                persona="comfort", compliance_rate=opts.compliance_rate, spawn=spawn,
                riders=[a.model_dump() for a in riders], stops=stops, hall_request=hall)


def evaluate_jev(count, wheelchair, extra_cm):
    """Same scoring rule as evaluateMockJevDecision. Load and demand are simulated."""
    if wheelchair:
        load, traffic, space, need, benefit = 74, "moderate", 76, "Wheelchair priority", 9.4
    else:
        # 48 cm after a typical 10 cm vision allowance. No inference means no allowance.
        load, traffic, space, need, benefit = 76, "peak", 58 - extra_cm, "Bulky suitcase", 4.2
    delay = floor(count * 1.9 * (1.45 if traffic == "peak" else 1) + .5)
    penalty = delay / 2.2 * (1.08 if load >= 75 else .9)
    score = floor(10 * (benefit + (2.1 if space >= 70 else -1.2) - penalty) + .5) / 10
    action = "stop" if score >= 0 else "skip"
    reason = (f"{need} outweighs {delay}s of passenger delay" if score >= 0
              else f"{delay}s of passenger delay outweighs the benefit of this pickup")
    return dict(occupancyPct=load, trafficLevel=traffic, usableSpaceCm=space,
                boardingNeedLabel=need, boardingBenefitScore=benefit, onboardDelayCostSec=delay,
                onboardRiderCount=count, jevScore=score, recommendation=action, reason=reason)


def bypass(game, stop):
    """A hall request never takes precedence over a passenger's destination."""
    if stop["exiting"]:
        return False
    kind = stop["kind"]
    info = {}
    if kind == "skip_full":
        probe = solve(Solve(lift_type=game.round["lift_type"], riders=list(game.people.values()),
                            request_type=stop["boarding"][0], guidance_enabled=game.guidance))
        if probe["lobby_status"] != "FULL":
            return False
        headline, detail = "F8 · No space to board", "Doors stay closed. F5 remains selected for an onboard rider."
    elif kind == "skip_empty_lobby":
        game.external_lobby = "departed_cancelled"
        headline, detail = "F8 · Caller left", "The simulated lobby camera now sees an empty waiting zone."
    elif kind == "jev_adaptive":
        jev = evaluate_jev(len(game.people), stop["boarding"][0] == "wheelchair", game.pickup_extra)
        info["jevDecision"] = jev
        kind = "jev_" + jev["recommendation"]
        headline, detail = f'F{game.floor} · {jev["boardingNeedLabel"]}', jev["reason"]
    else:
        return False
    skip = kind != "jev_stop"
    game.decisions.append(dict(floor=game.floor, kind=kind, headline=headline, detail=detail,
                               timeSavedSec=12 if skip else 0, **info))
    if skip:
        # Hold the visual at this floor long enough to read the decision. Keep doors closed.
        game.remaining = 4.5
    return skip
