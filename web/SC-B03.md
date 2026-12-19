# Space Matters · SHINECON SC-B03

The phone renders the two views for the headset. Pair the controller with one device at a time.

## iPhone with the Windows simulation

Start `Start-iPhone-VR.cmd` and follow the [iPhone guide](../iPhone试玩.md). Pair SC-B03 to the iPhone. Hold **@ + Y** for 3–5 seconds and use an English keyboard. On this controller, forward, right, back and left send S, A, W and D. The centered position sends C. These letters describe the stick signals. No physical letter button, trigger or stick click is needed.

- Push forward or back to walk. Release to stop. Head tracking controls the direction you face.
- With **Head tracking**, center the dot on a button, a ring or a clear floor spot for about one second. Look away to cancel. The controller remains available throughout the ride.
- Tap the phone to enter VR with sound and allow motion. You can also flick the stick to start. In a ride, a short flick confirms once on release.
- Hold left or right for five seconds to choose a ride. Release, then flick left or right to browse. Leave the stick centered for four seconds to begin.
- After a ride ends, wait ten seconds for the next ride or flick to start immediately. The 16 rides repeat in order.
- Tap with two fingers for settings. Adjust **FOV +** or **FOV −** to suit the headset. On the trusted HTTPS link, use **ENABLE GYRO** to allow motion or **RECENTER** to reset the view.

The first ride calls the lift and boards automatically on launch. Follow **Press 1**, then **Step to new ring** when the wheelchair arrives at floor 8. Replays keep the manual hall and boarding controls. Using the stick cancels any unfinished gaze action. Center the stick and look at the next target to begin again. Gaze is paused during ride selection and settings.

If the trigger starts music or the keys change volume, use the stick alone. If a pointer moves, check the controller mode. Test the signals before putting on the headset.

## Laptop controls

1. Connect the phone and laptop to the same trusted Wi-Fi network. Open `/controller` on the PC. For the standalone Windows demo, use Node.js 22 or newer and run `Start-VR.cmd`.
2. Scan the QR code and wait for **Phone linked**. Keep the code private. Refreshing the PC page creates another room. Only one phone may use each room.
3. Test Enter on the computer, select **Enable laptop controls**, and keep the tab in front. The keyboard supports Enter and the arrow keys. If Windows recognizes the controller as a mouse, the panel can also test its click and **Lock mouse stick** can capture relative movement. Press Escape to unlock.
4. If pairing fails, select the address on the same network as the phone. Check for guest network isolation. Close old phone tabs before trying again.

## Other phone controllers

On the standard `/vr` page, expand **SC-B03 · Phone controller** and check the input name and counter. Use **Confirm**, **Recenter**, **Guidance** or the direction controls to map recognized inputs. Bindings are saved in this browser. Enable **Use controller in Phone VR**, then choose **Enter Phone VR**. Test the controller from neutral. The browser must receive the input for the mapping to work.

## Hosting

A trusted HTTPS connection and motion permission are needed for head tracking. See [MDN on device orientation permissions](https://developer.mozilla.org/en-US/docs/Web/API/DeviceOrientationEvent/requestPermission_static).

The standalone Windows package looks for `certs/cert.pem` and `certs/key.pem`. Supply your own certificate covering the server name or IP. Keep keys private and restrict the demo to the local network. Restart after changing the certificates. Press Ctrl+C to stop the standalone demo.

The standalone build runs the local simulation. The controller relay uses `/ws/phone-controller` for actions and normalized movement. Stale motion expires after 250 ms. The admin monitor uses `/ws/relay`. Both require WebSocket support. The standalone package excludes Qwen and Colab.

## Build from source

Run these commands in `web`. Both Vite development and preview servers include the controller relay.

```sh
npm ci
npm test
npm run build
npm run preview
```

Open `/controller` or `/vr` on the advertised port. For the standalone Windows package, bundle the server below. Include the resulting file, `dist`, `scripts/start-vr.cmd`, and the ws license.

```sh
npx --no-install esbuild scripts/serve-vr.ts --bundle --platform=node --format=cjs --target=node20 --outfile=serve-vr.cjs --external:bufferutil --external:utf-8-validate
```
