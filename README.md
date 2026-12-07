# 🕹️ LUCKY GRAB — QR-Controlled Lucky Draw (Claw Machine · Tablet Web & Local Server)

Set up the claw machine on a large screen (tablet, TV, or PC):

1. Use the **on-screen touch pad** to move the claw and press `GRAB!`, or
2. Let guests scan the screen's **QR code** with their phones to control the claw and grab a prize.

Like Draw-it, the game can also run without a server as a **static website on GitHub Pages**. The tablet and guests' phones can connect in real time through the public `ntfy.sh` relay, even when they are on different Wi-Fi networks (for example, Wi-Fi and LTE/5G).

---

## 🌐 1. Play in a browser (no installation required)

| Screen | URL |
| --- | --- |
| **Main claw machine (tablet or large screen)** | <https://iamakmi.github.io/lucky-grab/> |
| **Phone controller** | `https://iamakmi.github.io/lucky-grab/controller.html?room=<room-code>` (the QR code connects automatically) |
| **Admin page** | <https://iamakmi.github.io/lucky-grab/admin.html> |

### Features

- **🎮 On-screen tablet controls**: Use the directional pad and `GRAB!` button in the lower-left corner to play without a phone. Toggle the pad with the `🎮` button in the upper-right corner.
- **📱 QR code phone controls**: Scan the QR code or enter the six-digit room code to use a phone as a wireless joystick.
- **🎁 Christmas gift boxes**: Gift boxes are included as prizes and can be grabbed just like the balls. Christmas artwork appears on the machine's three interior walls.
- **⚙️ Admin settings** (the `⚙️` or `🛠️` button in the upper-right corner):
  - Adjust text size (`70%`–`160%`) in real time.
  - Change the QR code position (six options) and size (`70%`–`140%`).
  - Edit the prize list and restock prizes (`🔄`).

---

## 1. Requirements (one-time setup)

### ① Install Node.js

1. Visit **https://nodejs.org** in your browser.
2. Download the **LTS** version.
3. Run the installer and click **Next → Next → Install**.
4. Restart your computer after installation (recommended, but not required).

> If Node.js is already installed, skip this step.

### ② Extract the project

Extract `lucky-grab.zip` somewhere easy to find, such as your **Desktop** or **Documents** folder.

---

## 2. Run the game

### Windows

Double-click **`start.bat`** in the extracted project folder.

> 💡 A terminal window will open and display status messages. **Keep this window open** while you play; closing it stops the game.

### macOS / Linux

Open a terminal, go to the project folder, and run:

```bash
cd ~/Desktop/lucky-grab
chmod +x start.sh     # Run once
./start.sh
```

### (Optional) Run from the command line

```bash
cd lucky-grab
npm install     # Run once
npm start
```

The terminal will display addresses similar to:

```
🖥️  Main display:     http://localhost:3000
📱 Phone controller:  http://192.168.0.12:3000/controller
```

- The main display opens automatically. If it does not, visit `http://localhost:3000` in your browser.
- For a TV or monitor, press the **⛶** button in the upper-right corner to enter full-screen mode.

---

## 3. Join with a phone

1. Connect the phone to the **same Wi-Fi network as the PC**.
2. Point the phone's camera at the **QR code** on the PC display.
3. Tap the link to open the controller.
4. Press and hold the **direction buttons (▲▼◀▶)** to move the claw.
5. Press **GRAB** when you're ready.
6. The claw will descend and pick up a capsule. If you win, the prize is shown on the display.

> 📌 Up to three players can enter their names and play at the same time. Each phone controls its own claw.

**If the QR code does not work**: Enter the address shown on the PC display directly in the phone's browser, for example `http://192.168.x.x:3000/controller`.

---

## 4. Change prizes — `prizes.json`

Open **`prizes.json`** in a text editor to edit the prizes. Changes take effect after you stop the server with `Ctrl+C` and start it again.

```json
{
  "title": "LUCKY GRAB",
  "subtitle": "A QR-controlled lucky draw",
  "grabDurationMs": 6000,
  "prizes": [
    {
      "id": "americano",
      "name": "Starbucks Americano",
      "color": "#34d399",
      "emoji": "☕",
      "weight": 30,
      "quantity": 8
    }
  ]
}
```

| Property | Description |
| --- | --- |
| `name` | Prize name shown on screen. |
| `color` | Capsule color in `#RRGGBB` format (for example, `#ff4fa8`). |
| `emoji` | Optional emoji displayed next to the prize name. |
| `weight` | Relative chance of winning. A higher number means a higher chance (for example, `30 : 25 : 20`). |
| `quantity` | Number of prizes available. A prize will no longer be awarded when its stock runs out. |

- To **add a prize**, copy a `{ ... }` object and separate it from the others with a comma.
- To add a **no-prize outcome**, use a name such as `"Sorry, no prize"` and a large quantity such as `"quantity": 999`.
- A `weight` of `0` means the prize will not be selected.

### Reset remaining stock

Draw results are saved in `data/prize-state.json`, so remaining stock is preserved when the server restarts. To restore the original quantities, stop the server with `Ctrl+C` and run:

```bash
npm run reset
```

Start the server again with `npm start` (or `start.bat`) to load the quantities from `prizes.json`. You can also delete `data/prize-state.json` manually. Changing a prize's `quantity` in `prizes.json` automatically resets that prize to its new quantity.

---

## 5. More options

| Feature | How to use it |
| --- | --- |
| **Test on the PC** | Use the `← ↑ ↓ →` arrow keys to move and the spacebar to grab. |
| **Full-screen mode** | Press the **⛶** button in the upper-right corner or press `F11`. |
| **Mute sound** | Press the **🔈** button in the upper-right corner. |
| **Change the port** | Run `PORT=4000 npm start` (Windows: `set PORT=4000 && npm start`). |

---

## 6. Troubleshooting

| Symptom | Solution |
| --- | --- |
| The `start.bat` window opens and immediately closes. | Node.js may not be installed. Review the installation steps above. |
| `'npm' is not recognized` | Install Node.js and restart your computer. |
| The QR link will not open on a phone. | Make sure both devices are on the same Wi-Fi, allow access if prompted by Windows Firewall, or enter the address manually. |
| The display says "Waiting for controller connection." | Make sure the controller page is open on the phone. Guest Wi-Fi networks may prevent devices from connecting to each other. |
| Only a `localhost` address is shown. | Check that Wi-Fi is enabled and connected, then restart the server. |
| The port is already in use. | The server automatically tries the next port (3001, 3002, and so on). Use the address printed in the terminal. |
| Connecting from more than one PC. | Open the main display (`/`) on one PC and connect the other devices as controllers (`/controller`). |

---

## 7. Project structure

```
lucky-grab/
├── start.bat          ← Windows launcher (double-click to run)
├── start.sh           ← macOS/Linux launcher
├── server.js          ← HTTP and WebSocket server
├── prizes.json        ← Prize configuration
├── package.json
├── README.md
├── lib/ws.js          ← Lightweight WebSocket implementation; no external package required
├── data/              ← Remaining stock is saved here at runtime
└── public/
    ├── index.html     ← Main display
    ├── controller.html← Phone controller
    ├── css/, js/      ← Styling and 3D rendering
    └── vendor/qrcode.js (MIT, QR code generation)
```

---

## 8. Game rules

- Up to three players can control their own claw in each round.
- **Only gift boxes are winning prizes**; grabbing a ball is a loss.
- The first player to grab a gift box wins the round. Everyone must scan the QR code again to join the next round.
- Remaining prize quantities are shown at the bottom of the display in real time.
- When all gift boxes are gone, the game displays a sold-out message. Increase the quantity in `prizes.json` to restock.

Have fun! 🎉
