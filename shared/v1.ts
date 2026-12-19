// Space Matters v1. Coordinates are relative to the moving cabin group.
export type LiftType = "compact" | "standard" | "large" | "huge";
export type Persona = "comfort" | "luggage" | "elderly" | "family" | "wheelchair" | "cart" | "stroller";
export type XY = [number, number];
export type LiftClassSpec = {width:number; depth:number; height:number; door:number};
export const cmToThree = (x:number,y:number,w=160,d=140): [number,number,number] =>
  [(x-w/2)/100,0,(d/2-y)/100];
export const threeToCm = (x:number,z:number,w=160,d=140): XY =>
  [x*100+w/2,d/2-z*100];
export type Mission = "vienna_door_hog" | "step_out_back" | "fragile_delivery" | "s1_no_intervention" | "truly_full_wait_next" |
  "skip_full_onboard" | "skip_empty_lobby" | "jev_adaptive_75";
export type Decision = {
  floor: number; kind: "skip_full" | "skip_empty_lobby" | "jev_skip" | "jev_stop";
  headline: string; detail: string; timeSavedSec: number;
  jevDecision?: {
    occupancyPct: number; trafficLevel: "normal" | "moderate" | "peak";
    usableSpaceCm: number; boardingNeedLabel: string; boardingBenefitScore: number;
    onboardDelayCostSec: number; onboardRiderCount: number; jevScore: number;
    recommendation: "stop" | "skip"; reason: string;
  };
};
export interface HallRequestEvent {
  mission?: Mission;
  event:"hall_request"; floor:number; direction:"down"; request_type:Persona;
  session_id?:string; timestamp_ms?:number; scenario_id?:number; seed?:number;
  lift_type?:LiftType; extra_clearance_cm?:number; showcase?:boolean; pickup_extra_cm?:number;
}
export interface ControlConfig {
  event:"control_config"; input_mode?:"sim"; guidance_enabled?:boolean;
  compliance_rate?:number; lift_type?:LiftType; seed?:number; scenario_id?:number;
}
export interface PlayerState {
  ride_step?:number; ride_event?:"walk"|"confirm"|"bump";
  event:"player_state"; in_cabin:boolean; x_cm:number; y_cm:number; yaw_rad?:number;
  pitch_rad?:number; persona?:Persona; pressed_floor?:number;
}
export interface Rider {
  id:string; cls:string; persona:Persona; x_cm:number; y_cm:number; source:"sim";
  radius_cm:number; width_cm:number; depth_cm:number; compliant:boolean; stubborn:boolean;
  group_id:string|null; extra_clearance_cm:number; destination:number;
  action:"idle"|"player"|"step"|"refuse"|"exit"|"board"|"wait";
}
export type LanePlan = { lane_cm: number; player_cm: number; move_cm: number; status: "CLEAR"|"SHIFTING"|"FULL" };
export interface GuidanceFrame {
  ride_task?:{index:number; seconds:number; turns:number; bumps:number; delay:number; score:number};
  mission?: Mission; decisions?: Decision[];
  external_lobby?: "idle" | "waiting" | "departed_cancelled";
  intervention_mode?: "reallocate" | "standby_no_intervention";
  comparison?: { base: LanePlan; actual: LanePlan } | null;
  event:"guidance_frame"; source:"sim"; seq:number; timestamp_ms:number;
  solver_latency_ms:number; floor:number; lift_type:LiftType; scenario_id:number|null;
  phase:"idle"|"pre_arrival"|"boarding"|"select_floor"|"travel"|"exchange"|"arrived"|"incompatible"|"wait_next";
  lobby_status:"CLEAR"|"SHIFTING"|"FULL"; doors_open:boolean; pre_arrival_sec:number;
  compliance_rate:number; guidance_enabled:boolean; wait_next_sec:number;
  request_type:Persona; riders:Rider[]; exit_id:string|null;
  shift_assignments:Array<{rider_id:string;from_xy:XY;to_xy:XY;shift_cm:number;priority:number}>;
  incoming_spot:null|{x_cm:number;y_cm:number;radius_cm:number;label:"YOUR SPOT";corridor_width_cm:number};
  clear_corridor_poly:XY[]; lane_path_cm:XY[]; lane_width_cm?:number; privacy_blob_grid:null;
  metrics:{occupancy_pct:number;doorway_clear:boolean|null;avg_spacing_cm:number;solver_ms?:number};
  telemetry:{npc_shift_cm:number;boarded_first_car:boolean|null;
    events:Array<{floor:number;id?:string;kind:Persona;result:"blocked"|"boarded"|"exited"}>};
  player_view:{yaw_rad:number;pitch_rad:number};
}
export type ClientEvent = HallRequestEvent | ControlConfig | PlayerState;
export type ServerEvent = GuidanceFrame | {event:"error";message:string};
