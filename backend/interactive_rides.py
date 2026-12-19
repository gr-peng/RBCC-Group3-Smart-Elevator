"""Two player-paced rides. The simulator owns the floor, passenger routes and action gates."""
import json
import math
from pathlib import Path

from schemas import Rider

RIDES = json.loads((Path(__file__).resolve().parents[1] / 'shared' / 'interactiveRides.json').read_text(encoding='utf8'))


def along(path, progress):
    lengths = [math.dist(a, b) for a, b in zip(path, path[1:])]
    left = sum(lengths) * min(1, progress)
    for a, b, distance in zip(path, path[1:], lengths):
        if left <= distance:
            return [v + (w-v)*left/distance for v, w in zip(a, b)]
        left -= distance
    return path[-1]


class InteractiveRide:
    def __init__(self, game):
        self.game = game
        self.definition = RIDES[game.mission]
        self.stages = self.definition['stages']
        self.delivery = game.mission == 'fragile_delivery'
        self.index = 0
        self.seconds = 0.
        self.turns = self.bumps = self.delay = 0
        self.last_bump = -2.
        self.elapsed = 0.
        self.xy = [game.cabin.width/2, -105]
        self.people = dict(game.people)
        self.sync()

    @property
    def stage(self):
        return self.stages[self.index]

    def sync(self):
        game, stage = self.game, self.stage
        action = stage['action']
        game.floor = stage['floor']
        game.remaining = max(0., stage.get('seconds', 0) - self.seconds)
        game.phase = {'arrive':'pre_arrival', 'travel':'travel', 'press':'select_floor',
                      'done':'arrived'}.get(action, 'boarding' if game.floor == 10 else 'exchange')
        if action == 'travel':
            target = self.stages[self.index + 1]['floor']
            fraction = max(0., (self.seconds - .65) / (stage['seconds'] - .65))
            game.floor -= int((game.floor - target) * fraction)
        else:
            for actor in self.definition['cast']:
                if actor.get('joins') == game.floor and actor['id'] not in self.people:
                    x, y = actor['at']
                    self.people[actor['id']] = Rider(id=actor['id'], persona=actor['kind'],
                                                     x_cm=x, y_cm=y, destination=actor['dest'])
        if 'actor' in stage:
            key = stage['actor']
            self.people[key] = self.people[key].at(along(stage['path'], self.seconds/stage['seconds']))
        game.people = {k:v for k,v in self.people.items() if v.y_cm >= 0}
        if self.xy[1] >= 0:
            game.people['player'] = Rider(id='player', x_cm=self.xy[0], y_cm=self.xy[1])

    def advance(self, dt):
        if self.stage['action'] == 'done':
            return
        self.elapsed += dt
        self.seconds += dt
        if 'seconds' in self.stage and self.seconds >= self.stage['seconds']:
            self.next()
        else:
            self.sync()

    def next(self):
        stage = self.stage
        if stage['action'] == 'rotate':
            self.turns += 1
        if 'actor' in stage:
            key = stage['actor']
            actor = self.people[key]
            exiting = stage['action'] == 'exit'
            self.game.log.append(dict(floor=stage['floor'], kind=actor.persona, result='exited' if exiting else 'boarded'))
            if exiting:
                del self.people[key]
            else:
                self.people[key] = actor.at(stage['path'][-1])
        if 'seconds' not in stage:
            self.delay += max(0, int(self.seconds - 10))
        self.index += 1
        self.seconds = 0.
        self.sync()

    def free(self, x, y, turning=False):
        cabin = self.game.cabin
        hx, hy = (24,24)
        if self.delivery:
            hx, hy = (53,53) if turning else (26,46) if self.turns % 2 else (46,26)
        if not (-110 <= x <= cabin.width + 110 and -180 <= y <= cabin.depth-hy):
            return False
        if y + hy > 0 and not hx <= x <= cabin.width - hx:
            return False
        if abs(y) < hy and abs(x - cabin.width/2) + hx > cabin.door/2:
            return False
        return all(abs(x-r.x_cm) >= hx+r.shape.hx or abs(y-r.y_cm) >= hy+r.shape.hy
                   for r in self.people.values())

    def handle(self, event):
        if event.ride_step != self.index or 'seconds' in self.stage or self.stage['action'] == 'done':
            return
        if event.ride_event == 'bump':
            if self.delivery and self.elapsed-self.last_bump >= .8:
                self.bumps += 1
                self.last_bump = self.elapsed
            return
        if event.ride_event not in ('walk', 'confirm'):
            return
        x, y = event.x_cm, event.y_cm
        if not (-110 <= x <= 350 and -180 <= y <= 220):
            return
        count = max(1, math.ceil(math.dist(self.xy, [x,y])/2))
        if any(not self.free(self.xy[0]+(x-self.xy[0])*i/count, self.xy[1]+(y-self.xy[1])*i/count)
               for i in range(1, count+1)):
            return
        self.game.yaw, self.game.pitch = event.yaw_rad, event.pitch_rad
        self.xy = [x, y]
        self.sync()
        if event.ride_event != 'confirm':
            return
        if self.stage['action'] == 'press':
            if event.pressed_floor != 1 or y < 24:
                return
        else:
            if math.dist(self.xy, self.stage['to']) > 1 or not self.free(x,y,self.stage['action']=='rotate'):
                return
        self.next()

    def update_frame(self, frame):
        a = self.stage
        rows = []
        for rider in self.people.values():
            active = rider.id == a.get('actor')
            action = ('exit' if a['action']=='exit' else 'board') if active else ('wait' if rider.y_cm < 0 else 'idle')
            rows.append(rider.wire(action))
        rows.append(Rider(id='player',x_cm=self.xy[0],y_cm=self.xy[1]).wire('player'))
        delay = self.delay + (max(0, int(self.seconds-10)) if a['action'] in ('move','rotate','press') else 0)
        frame.update(riders=rows, ride_task=dict(index=self.index, seconds=round(self.seconds,3),
                     turns=self.turns, bumps=self.bumps, delay=delay, score=max(0,100-5*self.bumps-delay)))
