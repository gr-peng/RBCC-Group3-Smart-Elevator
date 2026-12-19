import unittest

from game import Game
from interactive_rides import RIDES
from schemas import Hall, Pose
from solver.grid import swept


class InteractiveTest(unittest.TestCase):
    def start(self, name):
        self.game = Game()
        ride = RIDES[name]
        self.game.handle(Hall(event="hall_request", mission=name, floor=10,
                              lift_type=ride['lift'], scenario_id=ride['case']))
        self.ride = self.game.interactive
        self.assertEqual(len(self.ride.people), 7 if name == 'step_out_back' else 6)
        self.assertEqual(self.game.frame()['phase'], 'pre_arrival')
        self.game.advance(2)

    def act(self, xy=None, kind='confirm', step=None, floor=None):
        x, y = xy or self.ride.xy
        self.game.handle(Pose(event='player_state', x_cm=x, y_cm=y, in_cabin=y>=0,
                              ride_step=self.ride.index if step is None else step,
                              ride_event=kind, pressed_floor=floor))

    def play(self, name, via):
        self.start(name)
        order = []
        while self.ride.stage['action'] != 'done':
            i, a = self.ride.index, self.ride.stage
            order.append(a['action'])
            if a.get('seconds'):
                if 'actor' in a:
                    self.check_passage(a)
                self.game.advance(a['seconds']/2)
                if 'actor' in a:
                    r = next(r for r in self.game.frame()['riders'] if r['id'] == a['actor'])
                    self.assertNotEqual([r['x_cm'],r['y_cm']], a['path'][0])
                    self.assertTrue(self.ride.free(*self.ride.xy))
                self.game.advance(a['seconds']/2+.01)
            else:
                self.game.advance(1)
                self.assertEqual(self.ride.index, i)
                for pt in via.get(i, []):
                    self.act(pt, 'walk')
                    self.assertEqual(self.ride.xy, pt)
                if a['action'] == 'press':
                    self.act(floor=2)
                    self.assertEqual(self.ride.index, i)
                    self.act(floor=1)
                else:
                    self.act(a['to'])
            self.assertEqual(self.ride.index, i+1, a)
            self.act(step=i)
            self.assertEqual(self.ride.index, i+1)
        f = self.game.frame()
        self.assertEqual((f['phase'],f['floor'],f['ride_task']['score']), ('arrived',1,100))
        self.assertEqual([r['result'] for r in self.game.log], ['exited']*order.count('exit')+['boarded'])

    def check_passage(self, stage):
        actor = self.ride.people[stage['actor']]
        path = stage['path']
        self.assertEqual(list(actor.xy), path[0])
        # Test the entire route, especially corners and crossing the threshold.
        for start, end in zip(path, path[1:]):
            for other in self.ride.people.values():
                if other.id == actor.id:
                    continue
                self.assertFalse(swept(actor.shape, start, end, other.shape, other.xy),
                                 (actor.id, other.id, start, end))
        # Riders actually need the space the player vacated.
        previous = [s['to'] for s in self.ride.stages[:self.ride.index] if s['action']=='move']
        blocked = False
        for n in range(101):
            self.ride.seconds = n * stage['seconds']/100
            self.ride.sync()
            self.assertTrue(self.ride.free(*self.ride.xy), (stage['actor'],n))
            blocked |= not self.ride.free(*previous[-2])
            r = self.ride.people[actor.id]
            if abs(r.y_cm) < r.shape.hy:
                c = self.game.cabin
                self.assertLessEqual(abs(r.x_cm-c.width/2)+r.shape.hx, c.door/2)
        self.assertTrue(blocked, stage['label'])
        self.ride.seconds = 0
        self.ride.sync()

    def test_step_out(self):
        self.play('step_out_back', {8:[[105,-85]], 10:[[105,132]]})
        self.assertEqual(len(self.game.log), 3)
        self.assertEqual(self.game.people['npc_8'].persona,'stroller')
        self.assertEqual(len(self.game.people),7)

    def test_delivery(self):
        self.play('fragile_delivery', {13:[[120,115]]})
        self.assertEqual(self.ride.turns,3)
        self.assertNotIn('player',self.game.people)

    def test_constraints(self):
        self.start('fragile_delivery')
        self.assertFalse(self.ride.free(120,45))
        self.act()
        self.assertTrue(self.ride.free(120,45))
        self.act([61,45])
        self.assertEqual(self.ride.xy,[120,-105])
        self.act(kind='bump')
        self.act(kind='bump')
        self.game.advance(14)
        self.assertEqual(self.game.frame()['ride_task']['score'],91)
        self.assertEqual(self.ride.index,2)

    def test_wait_for_both_steps(self):
        self.start('step_out_back')
        self.act([105,52])
        self.act(floor=1)
        self.game.advance(4)
        self.game.advance(22)
        self.assertEqual(self.ride.index,4)
        self.act([105,-85])
        self.game.advance(20)
        self.assertEqual(self.ride.index,5)
        self.assertFalse(self.game.log)
        self.game.handle(Hall(event="hall_request", mission='vienna_door_hog', floor=10, scenario_id=2))
        self.assertNotIn('ride_task',self.game.frame())
