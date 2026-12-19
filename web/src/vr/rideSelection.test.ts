import { describe, expect, it, vi } from 'vitest';
import { ADVANCE_MS, CHOICE_MS, HOLD_MS, RideSelection } from './rideSelection';
import { PhoneInput, RemoteInput } from './shinecon';

describe('Phone VR ride selection', () => {
  it('starts the next ride once, including rollover', () => {
    const start = vi.fn();
    const r = new RideSelection(13, 14, start);
    r.finish();
    r.tick(ADVANCE_MS - 1);
    r.finish();
    expect(start).not.toHaveBeenCalled();
    r.tick(1);
    r.tick(1000);
    expect(start.mock.calls).toEqual([[0]]);
  });
  it('keeps short flicks as single confirmations on release and ignores drift from walking', () => {
    const action = vi.fn();
    const r = new RideSelection(0, 14, vi.fn());
    const phone = new PhoneInput();
    phone.onSide = d => r.side(d, action);
    const input = new RemoteInput({},vi.fn());
    phone.text(input, 's', 0);
    phone.text(input, 'a', 40);
    phone.text(input, 'c', 80);
    expect(action).not.toHaveBeenCalled();
    phone.text(input, 'a', 100);
    phone.text(input, 'a', 300);
    r.tick(300);
    expect(action).not.toHaveBeenCalled();
    phone.text(input,'c',400);
    phone.text(input,'c',410);
    expect(action).toHaveBeenCalledTimes(1);
  });
  it('lets a five second hold finish even in the final second of the countdown', () => {
    const action = vi.fn();
    const start = vi.fn();
    const r = new RideSelection(0,14,start);
    r.finish();
    r.tick(ADVANCE_MS-300);
    r.side(-1,action);
    expect(r.tick(HOLD_MS-1).choice).toBeNull();
    expect(r.tick(1).choice).toBe(13);
    r.tick(2500);
    r.side(0,action);
    r.tick(CHOICE_MS-1);
    r.side(1,action);
    r.side(0,action);
    r.side(1,action);
    r.side(0,action);
    expect(r.tick(CHOICE_MS-1).choice).toBe(1);
    expect(start).not.toHaveBeenCalled();
    r.tick(1);
    expect(start.mock.calls).toEqual([[1]]);
    expect(action).not.toHaveBeenCalled();
  });
  it('cancels a partial hold when the page loses focus', () => {
    const action = vi.fn();
    const start = vi.fn();
    const r = new RideSelection(1,14,start);
    r.side(1,action);
    r.tick(4700);
    r.cancelHold();
    r.side(0,action);
    expect(r.tick(20000).choice).toBeNull();
    expect(action).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });
});
