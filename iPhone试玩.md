# Space Matters · iPhone VR

## Start on Windows

Double-click `Start-iPhone-VR.cmd` to open the [operator dashboard](http://127.0.0.1:5173/admin). Keep the PC and iPhone on the same Wi-Fi network. The QR code contains a temporary access token. Keep it private.

1. The default demo shows **SIMULATED DETECTIONS** with AI off. Use **Join QR** for the iPhone headset. For first-time certificate setup, use the [pairing page](http://127.0.0.1:5173/connect).
2. Turn off portrait orientation lock. Hold the phone sideways and tap **Tap to enter VR with sound**. Allow motion and listen for two notes before putting on the headset. If you hear nothing, tap with two fingers and choose **TEST SOUND**. Check the phone's media volume and audio output.
3. In the game, tap the screen with two fingers to show or hide settings. Use **FOV +** and **FOV −** to adjust the field of view from 78° to 128°. The default is 104°. The browser remembers your settings.

## Adjust the headset gap

Each phone scans **Join QR** on its own PC. Check the display profile on the start screen. If Auto shows the wrong size, choose **iPhone 14 Pro Max** or **iPhone 17** manually.

On the corresponding PC, use **Gap −** and **Gap +** just left of **Start 2:00**. Each click moves the two images closer together or farther apart by one 0.5 percentage point step. The displayed value comes from the phone. Both profiles start at 4% with different screen-size corrections. The timer can stay stopped.

The phone browser saves a separate gap per profile. The admin browser keeps a backup per profile and restores it if the phone has no saved value at the current address. Use the same admin browser on each PC. If several phones share a PC, select the player and check the profile before adjusting.

## Watch on the PC

Keep the dashboard visible. Click either overhead camera to select the player shown on the right. Both cameras and the simulated detection list use current game positions, including the player inside the cabin. Doorway status is estimated from the same positions. The labels and boxes are simulated, with no model inference.

To control the demo from another trusted device on the same Wi-Fi, click **LAN Admin** on the PC and scan its QR code or copy the private link. The link expires when the server restarts. **Join QR** opens the VR player instead.

Local Qwen stays off by default. The model files remain in `.vr-local/qwen`. To opt in on a future launch, set `SM_QWEN=1` in the launch environment before starting the server.

For a larger view, leave the [pairing page](http://127.0.0.1:5173/connect) open. It switches to a single live view of the latest headset, including head movement, passengers, floor, task and gaze progress. Sound plays on the phone. The PC indicator shows the browser audio status. Choose **Show QR** to pair again or **Return to live view** to watch. The QR returns when the phone disconnects.

## Play with gaze

Every ride starts facing the center of the elevator doors. This includes replays, automatic transitions and rides that start inside the car. Keep your head in your preferred forward position while the next ride loads. Head tracking continues normally once the ride starts.

Turn your head to follow the yellow arrow. Hold the center dot on the highlighted target for one second to activate it. Look away to cancel. A floor ring moves you to the required spot. The headset does not accept controller input or offer a ride picker.

Hold the dot on a clear floor spot for one second to move there. Look away before choosing another spot. Buttons and task rings take priority. Closed doors, other passengers and scripted sequences can restrict movement.

Each ride advances after a 3-second results screen. Ride 16 returns to ride 1. To change rides manually, select the device and push a scenario from the operator dashboard.

Every time you start **Make room**, look down to your right and hold your gaze on the yellow floor ring for one second to practice moving. The ring disappears after you move or after 10 seconds. On the first launch, the lift is called automatically and you board when it is ready. On replays, follow the arrows to call the lift and board. Look at the highlighted **1**, then the new ring at floor 8 to clear space for the wheelchair.

**02 · Step Out, Step Back** — Join seven passengers and select 1. At F8, step out into the lobby and move to the ring beside the door. Wait for both riders to exit, then get back in. At F5, take the back corner the second rider left so the stroller can board.

**03 · The Fragile Delivery** — Look down at the model to rotate it a quarter turn when prompted. Carry it between the two front riders and press 1. At F8, move closer to the four passengers in the back row and turn the model across the car. At F5, move aside for the suitcase. Turn the model lengthwise again at F1 and walk it out.

Passenger movement and travel happen between prompts. Each action allows ten seconds before the score drops by one point per extra second. Each contact with the model costs five points.

## Head tracking

Open [Head tracking](http://127.0.0.1:5173/connect?head=1) on the PC to view the certificate fingerprint and expiration. Only use the temporary certificate on a trusted network. On the phone, open the **Setup** page and tap with two fingers to download the certificate. Verify the SHA-256 fingerprint against the PC before installing. In Settings → General → About → Certificate Trust Settings, enable trust only for the matching Space Matters VR certificate. The server certificate covers the current private IP for seven days. The signing key is discarded.

Scan the **Head tracking** QR code and allow motion and orientation when entering VR. Turn the phone slightly to check that the view follows. The settings panel offers **ENABLE GYRO** and **RECENTER**. Stop and recheck the address and certificate if a warning appears. After the demo, remove the profile under Settings → General → VPN & Device Management. See [Apple's certificate instructions](https://support.apple.com/en-us/102390).

## Monitor and stop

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
