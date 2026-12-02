# EvalPulse

A streamlined, 100% open-source Android chess companion app (`com.skyblocknooobb.evalpulse`), powered by an embedded local ARM64 **Stockfish 19** engine (`libstockfish19.so`), compiled directly via CI workflow. Built as a technical experiment and local analysis tool, **EvalPulse** overlays Chess.com and Lichess with a minimalist HUD, ECO opening recognition, last-move tracking, 8 distinct engine personalities, background pondering, and configurable move playback.

> [!WARNING]
> **Disclaimer & Boundary:** Let's be direct—given its overlay HUD, personality mimicry, and human-paced move playback, this tool can and likely will be used to cheat in live games. **In no way do I condone cheating.** This project was built purely as an open-source technical experiment and local analysis tool. Using real-time engine assistance in games against human opponents violates platform Terms of Service and will result in an account ban. You assume full responsibility for how you use this software. **The author does not provide support for use in live games, and issues opened about bans or account flags will be closed.**

---

## Preview

| Board & HUD Overlay | Engine Analysis |
| :---: | :---: |
| ![Board Overview](assets/board.jpg) | ![Analysis HUD](assets/analyze.jpg) |

| Autoplay & Pacing | Config & Personalities |
| :---: | :---: |
| ![Autoplay Settings](assets/autoplay.jpg) | ![Config Tab](assets/config.jpg) |

---

## Features

* **🔓 100% Open-Source & Local Execution:** The engine runs natively on-device via JNI (`arm64-v8a`), with the build process fully reproducible from `.github/workflows/build.yml`. All board evaluations happen locally with zero external engine queries or third-party server traffic.
* **🌐 Cross-Platform Lichess & Chess.com Support:** Features a dual-platform DOM observer supporting both Chess.com (`wc-chess-board`) and Lichess (`cg-board`), complete with custom coordinate mapping and piece rendering scrapers.
* **💾 Persistent Local Settings:** All user preferences—including thread allocation, hash size, custom Elo, depth, active playstyles, and pacing toggles—are saved locally and persist across typical app restarts.
* **🧠 8 Distinct Personalities:** Tailor move selection and style (full descriptions available inside the in-app **About** tab):
  * **Engine Best**
  * **Human Realistic**
  * **Mikhail Tal**
  * **Magnus Positional**
  * **Bobby Fischer**
  * **Anatoly Karpov**
  * **Trickster / Trap**
  * **Speed / Bullet**
* **⚡ UCI Background Pondering:** Keeps Stockfish calculating in the background during the opponent's turn using the predicted reply (`go ponder`), so expected responses render instantly. If the opponent plays a different move, the engine restarts its search — occasionally making some turns slower than others.
* **⏱️ Adjustable Autoplay, Move Playback & Clock-Aware Pacing:** Built-in autoplay and move playback featuring configurable base delays, human-like timing variance, and automatic clock scaling.
* **🤖 Time-Pressure Behavior (Bot Games):** When playing against Chess.com or Lichess bots, simulates human clock behavior so the game feels natural rather than engine-perfect:
  * **Under 2 minutes:** ~40% faster move delivery with a small, realistic error window.
  * **Under 1 minute (Panic Scramble):** Rapid moves with human-like jitter and occasional time-scramble inaccuracies.
  * *Intended for bot games and offline analysis. It is not designed for, and should not be used in, games against human opponents.*
* **🎯 Accurate FEN & State Tracking:** Full FEN generation incorporating true En Passant target squares (`e3`, `d6`, etc.), halfmove clocks, and castling rights tracking.
* **📖 ECO Opening Recognition & Last-Move Tracking:** Real-time opening detection and accurate highlight tracking for the opponent's last played move.
* **📏 Elo & Depth Scaling:** Calibrate search depth (`1`–`30`) and target Elo (`800`–`3200 = MAX`).
* **🎨 Minimalist Overlay HUD:** Clutter-free board overlay rendered directly inside the WebView with crisp SVG best-move arrows, evaluation readouts, and opponent threat indicators.

---

## Download & Installation (Android)

1. Go to the [**Releases**](https://github.com/skyblocknooobb/evalpulse-android/releases/latest) page and download the latest signed **`EvalPulse.apk`** asset.
2. Install the APK (allow installation from unknown sources if prompted) and launch.
3. *Note: If upgrading from a previous debug build, uninstall the old version first so Android accepts the release signing key.*

### Permissions

* **Zero Runtime Permissions Required:** Because the HUD injects directly into the embedded WebView rather than drawing over external system apps, EvalPulse requires **no** overlay (`SYSTEM_ALERT_WINDOW`), accessibility, or storage permissions. It only uses standard `INTERNET` access to load Chess.com and Lichess.

---

## FAQ & Troubleshooting

* **"App not installed" error when updating:** You likely have an older debug build installed. Uninstall the previous version before installing the signed release APK.
* **HUD or arrows aren't showing up:** Make sure you have an active board loaded on Chess.com or Lichess and tap **Start Analysis** on the control bar.
* **Board not detected on Lichess:** Lichess's `cg-board` element is more sensitive to page layout changes than Chess.com's. If detection fails, reload the page — the observer reattaches automatically.
* **Engine takes too long on a move:** Lower the **Depth** slider (e.g., `12`–`16`), reduce Stockfish threads in the **Config** tab, or adjust your base delay settings.
* **Device compatibility:** The bundled binary targets `arm64-v8a` (64-bit Android devices). Older 32-bit (`armeabi-v7a`) devices are not supported out of the box.

---

## Building from Source

### Prerequisites

* **JDK 17**
* Android SDK (`compileSdk 34`, `minSdk 26`)

### Build Instructions

1. The JNI compilation and packaging of `libstockfish19.so` from the official upstream source (`sf_19` tag) is handled automatically via `.github/workflows/build.yml`.
2. Compile a debug build using the Gradle wrapper:
   ```bash
   ./gradlew assembleDebug
   ```
3. To build a signed release APK via GitHub Actions, configure `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, and `KEY_PASSWORD` in your repository secrets.

---

## License & Compliance

* **Wrapper Source Code:** The app wrapper source code (`app/src/main/java/...`, UI layouts, WebView integration scripts, and JNI bridge) is licensed under the **MIT License**.
* **Stockfish Engine & Binary Distribution:** `libstockfish19.so` is compiled from the **unmodified** official [Stockfish 19](https://github.com/official-stockfish/Stockfish) source (`sf_19` tag), fetched and built directly by `.github/workflows/build.yml`. No patches are applied to the engine source. Binary distributions of EvalPulse bundle this engine and therefore constitute a combined work governed by the **GNU General Public License v3.0 (GPLv3)**.

---

*Original by SaverinOnRails & ferdianhafid · Modified by Skyblocknooobb*
