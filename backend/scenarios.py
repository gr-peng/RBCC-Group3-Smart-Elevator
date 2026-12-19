"""Seeded round presets. All scene state is produced on the server."""
import random
import secrets
from config import LIFTS
from schemas import Rider

CASES = [
    ("Light car", "comfort", 8),
    ("Doorway cluster", "comfort", 15),
    ("Rear rider needs to exit", "comfort", 12),
    ("Two-way exchange", "comfort", 12),
    ("Wheelchair pickup", "comfort", 12),
    ("Handrail priority", "elderly", 10),
    ("Family stays together", "family", 10),
    ("Bulky item", "luggage", 8),
    ("Partial compliance", "comfort", 7),
    ("Wait for next car", "comfort", 6),
]
FITS = [tuple(LIFTS), ("standard","large"), ("standard","compact"), ("large","standard"),
        ("large","standard","huge"), ("standard","compact"), ("standard","large"),
        ("standard","large","huge"), ("standard","large","huge","compact"), ("standard","compact")]


def compliance(seed, rider, rate):
    return not rider.stubborn and random.Random(f"{seed}-{rider.id}").random() < rate


def scenario(options):
    if options.mission:
        from milestones import preset
        return preset(options)
    seed = options.seed if options.seed is not None else secrets.randbits(31)
    rng = random.Random(seed)
    allowed = [i for i in range(1,11) if not options.lift_type or options.lift_type in FITS[i-1]]
    case = options.scenario_id or rng.choices(allowed, weights=[CASES[i-1][2] for i in allowed])[0]
    title, default, _ = CASES[case-1]
    lift = options.lift_type or FITS[case-1][0]
    c = LIFTS[lift]
    w, d, m = c.width, c.depth, c.width/2
    floor = options.floor or rng.randint(8,12)
    persona = options.persona or default
    if not options.persona and case == 1:
        persona = rng.choices(["comfort","luggage","stroller","elderly","wheelchair"], [35,20,15,15,15])[0]
    riders, stops = [], []

    def add(x,y,kind="comfort",dest=1,stubborn=False):
        r = Rider(id=f"npc_{len(riders)+1}",x_cm=x,y_cm=y,persona=kind,
                  destination=dest,stubborn=stubborn)
        r.compliant = compliance(seed,r,options.compliance_rate)
        riders.append(r)

    def stop(level, *arrivals):
        if 1 < level < floor:
            stops.append(dict(floor=level, boarding=list(arrivals),
                              exiting=[a.id for a in riders if a.destination == level]))

    # The pitch route is opt-in. Preserve the original ten training scenarios.
    if options.showcase:
        if (case, lift, persona) != (4, "large", "comfort") or floor < 8:
            raise ValueError("The two-stop demo needs a commuter in the large lift above F7")
        title = "Make room at the door"
        # Keep the sill clear for the player, with a free pocket to their left.
        add(40,115)
        add(w-35,75)
        stop(7,"luggage")
        stop(4,"stroller")
        stops[-1]["exiting"] = ["pickup_1"]
    elif case == 1:
        if rng.randrange(2) and lift != "compact" and persona == "comfort":
            add(25,d-25)
    elif case in (2,9):
        if w >= 160:
            add(m-55,45,stubborn=case==9)
            add(m,45)
            add(m+55,45)
        else:
            add(25,45,stubborn=case==9)
            add(w-25,45)
    elif case == 3:
        add(min(w-25,m+40),d-25,"elderly",6)
        add(m-10,25)
        stop(6)
    elif case == 4:
        add(max(25,m-55),40,dest=7)
        add(min(w-25,m+55),40,dest=7)
        stop(7,"stroller","comfort")
    elif case == 5:
        if w >= 210:
            add(m-35,65)
        stop(5,"wheelchair")
    elif case == 6:
        if w >= 160:
            add(25,d-25,"elderly")
    elif case == 7:
        add(25,d-25)
    elif case == 8:
        if w >= 210:
            add(35,d-55,"cart")
        elif w >= 160:
            add(25,d-25)
    elif case == 10:
        for y in (25,80):
            for x in range(25,w-24,55):
                add(x,y)
    if not stops:
        stop(rng.randint(2,max(2,floor-1)),"comfort")
    if not options.showcase and floor >= 8 and stops[-1]["floor"] >= 4 and rng.random() < .35:
        stop(2,"elderly")
    return dict(scenario_id=case, title=title, lift_type=lift, cabin_cm=c._asdict(),
                seed=seed, floor=floor, persona=persona, compliance_rate=options.compliance_rate,
                riders=[a.model_dump() for a in riders], stops=stops,
                hall_request=dict(event="hall_request", floor=floor, direction="down",
                                  request_type=persona, **({"showcase":True} if options.showcase else {}), seed=seed, scenario_id=case, lift_type=lift))
