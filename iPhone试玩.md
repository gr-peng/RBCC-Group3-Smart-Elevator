# Space Matters · iPhone VR

## Start on Windows

Double-click `Start-iPhone-VR.cmd` and open the [pairing page](http://127.0.0.1:5173/connect). Keep the PC and iPhone on the same Wi-Fi network. The QR code contains a temporary access token. Keep it private.

1. Choose **Controller test**. Scan the QR code with the iPhone camera. The PC runs the lift simulation and the phone renders both eyes. This HTTP link supports the controller test. Use **Head tracking** for motion.
2. Pair SC-B03 with the iPhone, select the English keyboard, and hold **@ + Y** for 3–5 seconds. If the stick moves a pointer, switch modes again.
3. Turn off portrait orientation lock. Hold the phone sideways. Test forward and back, release to center, then flick left or right to enter VR. You can also tap the screen to grant motion access before putting the phone into the headset.
4. In the game, tap the screen with two fingers to show or hide settings. Use **FOV +** and **FOV −** to adjust the field of view from 78° to 128°. The default is 116°. The browser remembers your settings.
5. For a backup confirm button, open [keyboard pairing](http://127.0.0.1:5173/connect?keys=1) or [keyboard pairing with head tracking](http://127.0.0.1:5173/connect?keys=1&head=1). Scan that code and leave the PC tab in the foreground. Use Enter or Space.

## Play with the stick and head tracking

Every ride starts facing the center of the elevator doors. This includes replays, automatic transitions and rides that start inside the car. Keep your head in your preferred forward position while the next ride loads. Head tracking continues normally once the ride starts.

| Gesture | Result |
| --- | --- |
| Push forward or pull back | Walk in the direction you face or back up. Release to stop. |
| Turn your head | Look and change your walking direction when motion is enabled. |
| Hold the center dot on a button or a ring for about 1 second | Activate it when the progress ring fills. Look away to cancel. |
| Hold the dot on a clear floor spot for about 1 second | Move there. Aim at a new spot to move again. |
| Flick left or right and release | Confirm the current action once. |
| Hold left or right for 5 seconds | Open the ride picker on the previous or next ride. |
| Flick left or right in the picker | Browse the 14 rides in either direction. |
| Leave the stick centered in the picker for 4 seconds | Start the highlighted ride. |
| Finish a ride | The next ride starts in 10 seconds. Flick to skip the wait or hold to choose. Ride 14 leads back to ride 1. |

Using the stick takes priority and resets the gaze timer. Return it to center between actions. This controller sends S, A, W, D for forward, right, back, left and C for center. The trigger may start music on iPhone. Leave it alone. No stick click is needed.

For **Make room**, follow **Call lift**, **Step into your spot**, **Press 1**, then **Step to new ring** at floor 8. The last step clears space for the wheelchair. Other rides use different prompts.

## Head tracking

Open [Head tracking](http://127.0.0.1:5173/connect?head=1) on the PC to view the certificate fingerprint and expiration. Only use the temporary certificate on a trusted network. On the phone, open the **Controller test** page and tap with two fingers to download the certificate. Verify the SHA-256 fingerprint against the PC before installing. In Settings → General → About → Certificate Trust Settings, enable trust only for the matching Space Matters VR certificate. The server certificate covers the current private IP for seven days. The signing key is discarded.

Scan the **Head tracking** QR code and allow motion and orientation when entering VR. Turn the phone slightly to check that the view follows. The settings panel offers **ENABLE GYRO** and **RECENTER**. Stop and recheck the address and certificate if a warning appears. After the demo, remove the profile under Settings → General → VPN & Device Management. See [Apple's certificate instructions](https://support.apple.com/en-us/102390).

## Monitor and stop

- The [controller page](http://127.0.0.1:5173/controller) also supports arrow keys. Scan its code, press Enter to test, choose **Enable laptop controls** and keep the page in front.
- Use [Monitor](http://127.0.0.1:5173/admin) to watch the phone session. Starting a desktop game creates a separate ride.
- If Wi-Fi isolates clients, try the iPhone hotspot. After any network change, run `Stop-iPhone-VR.cmd`, then `Start-iPhone-VR.cmd` and scan again. A new IP requires a new certificate.
- Double-click `Stop-iPhone-VR.cmd` to end the session. Ports 5173 and 8443 serve the phone. FastAPI listens on loopback. The default simulator runs without Qwen.

## Rebuild

This Windows installation uses Python 3.12 and Node.js 24. To set up another PC, create a Python 3.12 virtual environment named `.vr-env` in the repository root and run the following commands.

```powershell
.\.vr-env\Scripts\python.exe -m pip install -r backend/requirements.txt "qrcode[pil]>=7,<9" "cryptography>=43"
Set-Location web
npm ci --ignore-scripts
npm run build
npx --no-install esbuild scripts/phone-server.ts --bundle --platform=node --target=node22 --format=cjs --outfile=../.vr-local/gateway.cjs --external:bufferutil --external:utf-8-validate
Set-Location ..
.\Start-iPhone-VR.cmd
```

Keep `.vr-local` private. It contains pairing details and the TLS server key.
