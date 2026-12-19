import definitions from '../../../shared/interactiveRides.json';
import type { GuidanceFrame, PlayerState, XY } from '../../../shared/v1';
import type { RiderEntity, ScenarioConfig } from '../types/contract';
import { getLiftSpec } from './liftSpecs';

type RideId = keyof typeof definitions;
type Actor = { id: string; at: number[]; kind: 'comfort' | 'stroller' | 'luggage'; dest: number; joins?: number };
type Stage = {
  action: 'arrive' | 'move' | 'rotate' | 'press' | 'enter' | 'exit' | 'travel' | 'done';
  floor: number; label: string; seconds?: number; to?: XY; actor?: string; path?: XY[];
};
type Ride = { name: string; hook: string; lift: 'large' | 'huge'; cast: Actor[]; stages: Stage[] };
export const rides = definitions as Record<RideId, Ride>;
export const isInteractive = (id: string): id is RideId => Object.hasOwnProperty.call(rides, id);
const distance = (p: XY, q: XY) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const lerp = (p: XY, q: XY, k: number): XY => [p[0]+(q[0]-p[0])*k, p[1]+(q[1]-p[1])*k];

// Test the whole segment, including a glancing pass by a jamb between two
// network samples. Touching the boundary without crossing it is allowed.
function crosses(p: XY, q: XY, left: number, right: number, front: number, back: number) {
  let enter = 0, leave = 1;
  for (const [i,min,max] of [[0,left,right],[1,front,back]]) {
    const delta = q[i]-p[i];
    if (delta === 0) {
      if (p[i] <= min || p[i] >= max) return false;
      continue;
    }
    const a = (min-p[i])/delta, b = (max-p[i])/delta;
    enter = Math.max(enter, Math.min(a,b));
    leave = Math.min(leave, Math.max(a,b));
    if (enter >= leave) return false;
  }
  return true;
}

function avatar(a: Actor, pos = a.at): RiderEntity {
  const commuter = a.kind === 'comfort';
  return {
    id: a.id, archetype: a.kind === 'comfort' ? 'commuter' : a.kind,
    cls: commuter ? 'person' : 'luggage', source: 'sim', x_cm: pos[0], y_cm: pos[1],
    in_cabin: pos[1] >= 0, dest_floor: a.dest, compliant: true, radius_cm: a.kind === 'stroller' ? 30 : 25,
    color_variant: Number(a.id.slice(4)),
  };
}

export function interactiveConfig(id: RideId): ScenarioConfig {
  const r = rides[id];
  const joining = r.cast.find(a => a.joins)!;
  return {
    id, name: r.name, story: r.hook, lift_type: r.lift, start_floor: 10, destination_floor: 1,
    player_persona: 'commuter', recommended_compliance: 1, milestone_tag: 'S1',
    initial_cabin_riders: r.cast.filter(a => !a.joins).map(a => avatar(a)), lobby_companions: [],
    mid_ride_stops: [
      { floor: 8, title: 'Let riders out', kind: 'trapped_exit', request_type: 'comfort',
        exiting_rider_ids: r.cast.filter(a => a.dest === 8).map(a => a.id), boarding_riders: [], pre_arrival_sec: 4 },
      { floor: 5, title: 'Make room', kind: 'pickup', request_type: 'luggage',
        exiting_rider_ids: [], boarding_riders: [avatar(joining)], pre_arrival_sec: 4 },
    ],
  };
}

function along(path: XY[], progress: number): XY {
  const lengths = path.slice(1).map((q,i) => distance(path[i], q));
  let left = lengths.reduce((a,b) => a+b, 0) * progress;
  for (let i=0; i<lengths.length; i++) {
    if (left <= lengths[i]) return lerp(path[i], path[i+1], left/lengths[i]);
    left -= lengths[i];
  }
  return path[path.length-1];
}

export type TaskView = {
  index: number; action: Stage['action'] | 'call'; label: string; to?: XY; moving: boolean;
  turns: number; score: number; delay: number; bumps: number; delivery: boolean; hit: boolean;
};

// Live runs wait for a server acknowledgement at each gate. Local runs use the same
// stage descriptions and floor clock. Only the player's walking is predicted.
export class InteractiveRide {
  readonly ride: Ride;
  readonly pressIndex: number;
  readonly spec;
  readonly delivery: boolean;
  xy: XY;
  index = -1;
  seconds = 0;
  turns = 0;
  bumps = 0;
  delay = 0;
  door = 0;
  people: RiderEntity[];
  private path: XY[] = [];
  private waiting = 0;
  private cooldown = 0;
  private rotating = 0;
  private lastView?: TaskView;
  private lastSent: XY;
  private penalty = 0;
  constructor(readonly id: RideId, private send?: (event: PlayerState) => void) {
    this.ride = rides[id];
    this.pressIndex = this.ride.stages.findIndex(a => a.action === 'press');
    this.spec = getLiftSpec(this.ride.lift);
    this.delivery = id === 'fragile_delivery';
    this.lastSent = this.xy = [this.spec.width_cm/2, -105];
    this.people = interactiveConfig(id).initial_cabin_riders;
  }

  get stage(): Stage | undefined { return this.ride.stages[this.index]; }
  get moving() {
    const opening = (this.stage?.action === 'move' || this.stage?.action === 'rotate') && this.door < .75;
    return !!(opening || this.waiting || this.path.length || this.rotating);
  }
  get floor() {
    const a = this.stage;
    if (!a) return 10;
    if (a.action !== 'travel') return a.floor;
    const target = this.ride.stages[this.index+1].floor;
    return a.floor - Math.floor((a.floor-target)*Math.max(0, this.seconds-.65)/(a.seconds!-.65));
  }

  view(): TaskView {
    const a = this.stage;
    const delay = this.delay;
    const score = Math.max(0, 100 - 5*this.bumps - delay);
    const hit = this.cooldown > .35;
    const prev = this.lastView;
    if (prev && prev.index === this.index && prev.moving === this.moving &&
        prev.hit === hit && prev.delay === delay && prev.bumps === this.bumps && prev.turns === this.turns) return prev;
    return this.lastView = {
      index: this.index, action: a?.action ?? 'call', label: a?.label ?? 'Call lift', to: a?.to,
      moving: this.moving, delivery: this.delivery, turns: this.turns, bumps: this.bumps, score, hit, delay,
    };
  }

  call() { if (this.index < 0) this.index = 0; }

  receive(f: GuidanceFrame, people: RiderEntity[]) {
    const data = f.ride_task;
    if (!data || f.mission !== this.id || data.index < this.index) return;
    const changed = data.index !== this.index;
    if (changed || this.waiting < 0) {
      const me = f.riders.find(r => r.id === 'player');
      if (me) this.lastSent = this.xy = [me.x_cm, me.y_cm];
      this.waiting = 0;
      this.path = [];
    }
    if (data.turns !== this.turns) this.rotating = .45;
    this.index = data.index;
    this.turns = data.turns;
    this.seconds = data.seconds;
    this.bumps = data.bumps;
    this.delay = data.delay;
    if (changed || this.stage?.actor || this.people.length !== people.length) {
      this.people = people;
      this.faceAlongPath();
    }
  }

  private faceAlongPath() {
    const a = this.stage;
    if (!a?.path) return;
    const actor = this.people.find(p => p.id === a.actor);
    if (!actor) return;
    const progress = this.seconds/a.seconds!;
    const p = along(a.path,Math.max(0,progress-.01));
    const q = along(a.path,Math.min(1,progress+.01));
    actor.yaw_rad = Math.atan2(q[0]-p[0],p[1]-q[1]);
  }

  private updateLocal() {
    const a = this.stage!;
    const completed = this.ride.stages.slice(0, this.index);
    this.people = [];
    for (const actor of this.ride.cast) {
      const past = completed.find(s => s.actor === actor.id);
      if (past?.action === 'exit' || (actor.joins && a.floor > actor.joins)) continue;
      const active = a.actor === actor.id;
      const p = active ? along(a.path!, this.seconds/a.seconds!) : past?.path?.[past.path.length-1];
      const rider = avatar(actor, p);
      rider.exiting_now = active && a.action === 'exit';
      if (!rider.in_cabin || (active && a.action === 'enter')) rider.yaw_rad = rider.exiting_now ? 0 : Math.PI;
      this.people.push(rider);
    }
    this.faceAlongPath();
  }

  private next() {
    if (this.stage?.action === 'rotate') {
      this.turns++;
      this.rotating = .45;
    }
    this.penalty = this.delay;
    this.index++;
    this.seconds = 0;
    this.updateLocal();
  }

  free(p: XY, turning = false) { return this.clear(p,p,turning); }

  private clear(p: XY, q: XY, turning = false) {
    const { width_cm:w, depth_cm:d, door_width_cm:door } = this.spec;
    const [hx,hy] = !this.delivery ? [24,24] : turning ? [53,53] : this.turns % 2 ? [26,46] : [46,26];
    const [x,y] = q;
    if (x < -110 || x > w+110 || y < -180 || y > d-hy) return false;
    if (crosses(p,q,-Infinity,hx,-hy,Infinity) || crosses(p,q,w-hx,Infinity,-hy,Infinity) ||
        crosses(p,q,-Infinity,(w-door)/2+hx,-hy,hy) ||
        crosses(p,q,(w+door)/2-hx,Infinity,-hy,hy)) return false;
    return this.people.every(r => {
      const dx = hx+r.radius_cm;
      const dy = hy+(r.archetype === 'stroller' ? 47.5 : r.archetype === 'luggage' ? 42.5 : 25);
      return !crosses(p,q,r.x_cm-dx,r.x_cm+dx,r.y_cm-dy,r.y_cm+dy);
    });
  }

  // Use the doorway centre and clear turning points to route around doorposts
  // and riders, including when a manual walk ended away from the expected line.
  private route(goal: XY): XY[] {
    if (!this.free(goal)) return [];
    const cx = this.spec.width_cm/2;
    const points: XY[] = [this.xy, goal, [cx,this.xy[1]], [cx,goal[1]],
      ...this.ride.stages.flatMap(s => s.to ? [[cx,s.to[1]] as XY] : []),
      [this.xy[0],goal[1]], [goal[0],this.xy[1]], [cx,-150]];
    const queue: number[] = [0];
    const paths = new Map<number,XY[]>([[0,[]]]);
    for (const i of queue) {
      for (let j=1; j<points.length; j++) {
        if (paths.has(j) || !this.free(points[j]) || !this.clear(points[i],points[j])) continue;
        const route = [...paths.get(i)!,points[j]];
        if (j === 1) return route;
        paths.set(j,route);
        queue.push(j);
      }
    }
    return [];
  }

  private emit(event: PlayerState['ride_event']) {
    this.lastSent = this.xy;
    this.send?.({ event: 'player_state', ride_step: this.index, ride_event: event,
      x_cm: this.xy[0], y_cm: this.xy[1], in_cabin: this.xy[1] >= 0,
      pressed_floor: this.stage?.action === 'press' ? 1 : undefined });
  }

  private finish() {
    if (!this.send) return this.next();
    this.waiting = 2;
    this.emit('confirm');
  }

  private bump() {
    if (!this.delivery || this.cooldown) return;
    this.cooldown = .85;
    if (this.send) this.emit('bump');
    else this.bumps++;
  }

  confirm() {
    const a = this.stage;
    if (!a || this.moving || this.door < .75) return;
    if (a.action === 'move') this.glide(a.to!);
    if ((a.action === 'rotate' && this.free(this.xy,true)) || a.action === 'press') this.finish();
  }

  glide(target: XY) {
    if (this.stage?.action !== 'move' || this.moving || this.door < .75) return;
    const goal = this.stage.to!;
    this.path = this.route(distance(target,goal) < 34 ? goal : target);
  }

  walk(dx: number, dy: number) {
    if (this.stage?.action !== 'move' || this.waiting || this.rotating || this.door < .75) return;
    if (this.path.length) this.emit('walk');
    this.path = [];
    const p: XY = [this.xy[0]+dx,this.xy[1]+dy];
    if (!this.clear(this.xy,p)) return this.bump();
    this.step(p, false);
  }

  private step(p: XY, waypoint: boolean) {
    const goal = this.stage!.to!;
    this.xy = p;
    if (distance(p,goal) <= 10 && this.clear(p,goal)) {
      this.path = [];
      this.xy = goal;
      this.finish();
    } else if (waypoint || distance(this.lastSent,p) >= 4) this.emit('walk');
  }

  tick(dt: number) {
    this.cooldown = Math.max(0, this.cooldown-dt);
    this.rotating = Math.max(0, this.rotating-dt);
    if (this.waiting > 0 && (this.waiting -= dt) <= 0) this.waiting = -1;
    const a = this.stage;
    if (!a) return;
    if (!this.send) {
      this.seconds += dt;
      if (a.seconds && this.seconds >= a.seconds) this.next();
      else if (a.actor) this.updateLocal();
      else if (!a.seconds && a.action !== 'done') this.delay = this.penalty + Math.max(0, Math.floor(this.seconds-10));
    }
    const open = this.stage?.action !== 'arrive' && this.stage?.action !== 'travel';
    this.door = Math.min(1,Math.max(0,this.door+(open ? 2 : -2)*dt));
    if (this.path.length) {
      const target = this.path[0];
      const dist = distance(this.xy,target);
      if (dist <= 90*dt) {
        this.path.shift();
        this.step(target,true);
      } else this.step(lerp(this.xy,target,90*dt/dist),false);
    }
  }
}
