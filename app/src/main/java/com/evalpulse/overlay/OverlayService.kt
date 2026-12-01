package com.evalpulse.overlay

import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.*
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.*
import android.text.InputType
import android.view.*
import android.widget.*
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

class OverlayService : Service() {

    private lateinit var windowManager: WindowManager
    private lateinit var prefs: android.content.SharedPreferences

    // Overlay Windows
    private var hudView: View? = null
    private var fabView: View? = null
    private var arrowCanvasView: ArrowOverlayView? = null
    private var calibrationView: View? = null

    // Settings
    private var targetElo = 1500
    private var targetDepth = 12
    private var activeStyle = "best"
    private var showThreat = true
    private var isBlackPerspective = false
    private var isRunning = false

    // Saved 2-Corner Board Calibration (in screen pixels)
    private var boardLeft = 0f
    private var boardTop = 0f
    private var boardRight = 0f
    private var boardBottom = 0f

    // Screen Capture
    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var screenW = 1080
    private var screenH = 2400
    private var screenDensity = 320

    // Native Stockfish 19 Process
    private var sfProcess: java.lang.Process? = null
    private var sfWriter: BufferedWriter? = null
    private var sfReader: BufferedReader? = null
    private var isEngineBusy = false
    private var isEngineReady = false
    private var lastBoardHash = ""
    private val mainHandler = Handler(Looper.getMainLooper())
    private var scanRunnable: Runnable? = null

    // UI References
    private var statusText: TextView? = null
    private var moveText: TextView? = null
    private var evalText: TextView? = null
    private var reasonText: TextView? = null
    private var threatText: TextView? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        prefs = getSharedPreferences("evalpulse_prefs", Context.MODE_PRIVATE)

        targetElo = prefs.getInt("elo", 1500)
        targetDepth = prefs.getInt("depth", 12)
        activeStyle = prefs.getString("style", "best") ?: "best"
        showThreat = prefs.getBoolean("threat", true)
        isBlackPerspective = prefs.getBoolean("flipped", false)
        boardLeft = prefs.getFloat("bLeft", 0f)
        boardTop = prefs.getFloat("bTop", 0f)
        boardRight = prefs.getFloat("bRight", 0f)
        boardBottom = prefs.getFloat("bBottom", 0f)

        val realMetrics = android.util.DisplayMetrics()
        @Suppress("DEPRECATION")
        windowManager.defaultDisplay.getRealMetrics(realMetrics)
        screenW = realMetrics.widthPixels
        screenH = realMetrics.heightPixels
        screenDensity = realMetrics.densityDpi

        startForegroundNotification()
        setupArrowOverlay()
        setupHudOverlay()
        startNativeStockfish()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForegroundNotification()

        val resultCode = intent?.getIntExtra("RESULT_CODE", Activity.RESULT_CANCELED) ?: Activity.RESULT_CANCELED
        val data: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra("DATA", Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent?.getParcelableExtra("DATA")
        }

        if (resultCode == Activity.RESULT_OK && data != null) {
            try {
                val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                mediaProjection = mgr.getMediaProjection(resultCode, data)
                mediaProjection?.registerCallback(object : MediaProjection.Callback() {
                    override fun onStop() {
                        stopBoardLoop()
                    }
                }, mainHandler)
                setupVirtualDisplay()
            } catch (e: Exception) {
                reasonText?.text = "Capture init error: ${e.message}"
            }
        }
        return START_NOT_STICKY
    }

    private fun startForegroundNotification() {
        val channelId = "evalpulse_overlay_ch"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(channelId, "EvalPulse Overlay", NotificationManager.IMPORTANCE_LOW)
            getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
        }
        val notif = Notification.Builder(this, channelId)
            .setContentTitle("EvalPulse Overlay Active")
            .setContentText("Stockfish 19 NNUE running")
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(101, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        } else {
            startForeground(101, notif)
        }
    }

    private fun setupVirtualDisplay() {
        imageReader = ImageReader.newInstance(screenW, screenH, PixelFormat.RGBA_8888, 2)
        virtualDisplay = mediaProjection?.createVirtualDisplay(
            "EvalPulseCapture",
            screenW, screenH, screenDensity,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader?.surface, null, null
        )
    }

    // 1. Click-Through Fullscreen Arrow Canvas
    private fun setupArrowOverlay() {
        arrowCanvasView = ArrowOverlayView(this)
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                    WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        )
        windowManager.addView(arrowCanvasView, params)
    }

    // 2. Interactive Floating HUD + Minimized FAB
    private fun setupHudOverlay() {
        val hud = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(0xF212131A.toInt())
            setPadding(20, 14, 20, 14)
        }

        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val title = TextView(this).apply {
            text = "⚡ EvalPulse"
            textSize = 14f
            setTypeface(null, Typeface.BOLD)
            setTextColor(0xFFEAB308.toInt())
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val btnColor = Button(this).apply {
            text = if (isBlackPerspective) "♚ B" else "♔ W"
            textSize = 11f
            setOnClickListener {
                isBlackPerspective = !isBlackPerspective
                text = if (isBlackPerspective) "♚ B" else "♔ W"
                prefs.edit().putBoolean("flipped", isBlackPerspective).apply()
                lastBoardHash = ""
            }
        }

        val btnCalibrate = Button(this).apply {
            text = "🎯 Calib"
            textSize = 11f
            setOnClickListener { startTwoCornerCalibration() }
        }

        val btnHide = Button(this).apply {
            text = "✕"
            textSize = 12f
            setOnClickListener {
                hudView?.visibility = View.GONE
                fabView?.visibility = View.VISIBLE
            }
        }

        header.addView(title)
        header.addView(btnColor)
        header.addView(btnCalibrate)
        header.addView(btnHide)
        hud.addView(header)

        val btnToggle = Button(this).apply {
            text = "▶ Start Analysis"
            setBackgroundColor(0xFFEAB308.toInt())
            setTextColor(0xFF12131A.toInt())
            setOnClickListener {
                if (boardRight <= boardLeft || boardBottom <= boardTop) {
                    Toast.makeText(this@OverlayService, "Tap '🎯 Calib' first to mark the board corners!", Toast.LENGTH_LONG).show()
                    return@setOnClickListener
                }
                isRunning = !isRunning
                if (isRunning) {
                    text = "■ Stop Analysis"
                    setBackgroundColor(0xFFDC2626.toInt())
                    setTextColor(0xFFFFFFFF.toInt())
                    statusText?.text = "LIVE"
                    // Move HUD to bottom so it never covers rank 8 during screen capture
                    val lp = hudView?.layoutParams as? WindowManager.LayoutParams
                    if (lp != null) {
                        lp.gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
                        lp.y = 140
                        windowManager.updateViewLayout(hudView, lp)
                    }
                    startBoardLoop()
                } else {
                    text = "▶ Start Analysis"
                    setBackgroundColor(0xFFEAB308.toInt())
                    setTextColor(0xFF12131A.toInt())
                    statusText?.text = "READY"
                    stopBoardLoop()
                    arrowCanvasView?.clearArrows()
                }
            }
        }
        hud.addView(btnToggle)

        val styleRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val styles = listOf("best" to "Best", "human" to "Human", "tal" to "Tal", "positional" to "Posit.", "trickster" to "Tricky")
        val styleBtns = mutableListOf<Button>()
        for ((id, label) in styles) {
            val sb = Button(this).apply {
                text = label
                textSize = 10f
                setPadding(4, 4, 4, 4)
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                setTextColor(if (activeStyle == id) 0xFFEAB308.toInt() else 0xFF9CA3AF.toInt())
                setOnClickListener {
                    activeStyle = id
                    prefs.edit().putString("style", activeStyle).apply()
                    styleBtns.forEach { it.setTextColor(0xFF9CA3AF.toInt()) }
                    setTextColor(0xFFEAB308.toInt())
                    lastBoardHash = ""
                }
            }
            styleBtns.add(sb)
            styleRow.addView(sb)
        }
        hud.addView(styleRow)

        val inputsRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val eloLabel = TextView(this).apply {
            text = "ELO: "
            textSize = 12f
            setTextColor(0xFF9CA3AF.toInt())
        }
        val eloInput = EditText(this).apply {
            setText(targetElo.toString())
            inputType = InputType.TYPE_CLASS_NUMBER
            textSize = 13f
            setTextColor(0xFFEAB308.toInt())
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            setOnFocusChangeListener { _, hasFocus ->
                if (!hasFocus) {
                    val v = text.toString().toIntOrNull()?.coerceIn(800, 2600) ?: 1500
                    targetElo = v
                    setText(v.toString())
                    prefs.edit().putInt("elo", v).apply()
                }
            }
        }

        val depthLabel = TextView(this).apply {
            text = "  DEPTH: "
            textSize = 12f
            setTextColor(0xFF9CA3AF.toInt())
        }
        val depthInput = EditText(this).apply {
            setText(targetDepth.toString())
            inputType = InputType.TYPE_CLASS_NUMBER
            textSize = 13f
            setTextColor(0xFFEAB308.toInt())
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            setOnFocusChangeListener { _, hasFocus ->
                if (!hasFocus) {
                    val v = text.toString().toIntOrNull()?.coerceIn(1, 22) ?: 12
                    targetDepth = v
                    setText(v.toString())
                    prefs.edit().putInt("depth", v).apply()
                }
            }
        }

        inputsRow.addView(eloLabel)
        inputsRow.addView(eloInput)
        inputsRow.addView(depthLabel)
        inputsRow.addView(depthInput)
        hud.addView(inputsRow)

        val moveRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        moveText = TextView(this).apply {
            text = "Waiting..."
            textSize = 17f
            setTypeface(null, Typeface.BOLD)
            setTextColor(0xFFEAB308.toInt())
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        evalText = TextView(this).apply {
            text = "0.0"
            textSize = 13f
            setTextColor(0xFFF3F4F6.toInt())
        }
        statusText = TextView(this).apply {
            text = "  READY"
            textSize = 10f
            setTextColor(0xFF4ADE80.toInt())
        }
        moveRow.addView(moveText)
        moveRow.addView(evalText)
        moveRow.addView(statusText)
        hud.addView(moveRow)

        reasonText = TextView(this).apply {
            text = "Tap 🎯 Calib, then tap top-left & bottom-right corners of board."
            textSize = 11f
            setTextColor(0xFFF3F4F6.toInt())
        }
        threatText = TextView(this).apply {
            text = ""
            textSize = 10f
            setTextColor(0xFFF87171.toInt())
        }
        val footerText = TextView(this).apply {
            text = "Original by SaverinOnRails & ferdianhafid · Modified by Gemini (Hydrogen) & Desroy"
            textSize = 9f
            setTextColor(0xFF9CA3AF.toInt())
        }
        hud.addView(reasonText)
        hud.addView(threatText)
        hud.addView(footerText)

        val hudParams = WindowManager.LayoutParams(
            (screenW * 0.90).toInt(),
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            y = 140
        }

        makeViewDraggable(hud, header, hudParams)
        hudView = hud
        windowManager.addView(hud, hudParams)

        val fab = Button(this).apply {
            text = "⚡"
            textSize = 18f
            setBackgroundColor(0xFFEAB308.toInt())
            setTextColor(0xFF12131A.toInt())
            visibility = View.GONE
            setOnClickListener {
                visibility = View.GONE
                hudView?.visibility = View.VISIBLE
            }
        }
        val fabParams = WindowManager.LayoutParams(
            130, 130,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.BOTTOM or Gravity.END
            x = 30
            y = 160
        }
        fabView = fab
        windowManager.addView(fab, fabParams)
    }

    private fun makeViewDraggable(target: View, handle: View, params: WindowManager.LayoutParams) {
        var initX = 0
        var initY = 0
        var touchX = 0f
        var touchY = 0f
        handle.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    initX = params.x
                    initY = params.y
                    touchX = event.rawX
                    touchY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    params.x = initX + (event.rawX - touchX).toInt()
                    params.y = initY - (event.rawY - touchY).toInt()
                    windowManager.updateViewLayout(target, params)
                    true
                }
                else -> false
            }
        }
    }

    // 3. Two-Corner Tap Calibration (Full-screen coordinates aligned with ImageReader)
    private fun startTwoCornerCalibration() {
        var step = 0
        var x1 = 0f
        var y1 = 0f

        val overlay = object : View(this) {
            val paint = Paint().apply {
                color = 0x77000000
                style = Paint.Style.FILL
            }
            val textPaint = Paint().apply {
                color = 0xFFEAB308.toInt()
                textSize = 44f
                textAlign = Paint.Align.CENTER
                isFakeBoldText = true
            }
            val markerPaint = Paint().apply {
                color = 0xFF4ADE80.toInt()
                strokeWidth = 6f
                style = Paint.Style.STROKE
            }
            override fun onDraw(canvas: Canvas) {
                canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), paint)
                val msg = if (step == 0) "TAP TOP-LEFT CORNER OF BOARD" else "NOW TAP BOTTOM-RIGHT CORNER"
                canvas.drawText(msg, width / 2f, height * 0.18f, textPaint)
                if (step == 1) {
                    canvas.drawCircle(x1, y1, 24f, markerPaint)
                }
            }
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                    WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        )

        overlay.setOnTouchListener { _, event ->
            if (event.action == MotionEvent.ACTION_DOWN) {
                if (step == 0) {
                    x1 = event.rawX
                    y1 = event.rawY
                    step = 1
                    overlay.invalidate()
                } else {
                    boardLeft = min(x1, event.rawX)
                    boardTop = min(y1, event.rawY)
                    boardRight = max(x1, event.rawX)
                    boardBottom = max(y1, event.rawY)
                    prefs.edit()
                        .putFloat("bLeft", boardLeft)
                        .putFloat("bTop", boardTop)
                        .putFloat("bRight", boardRight)
                        .putFloat("bBottom", boardBottom)
                        .apply()

                    windowManager.removeView(overlay)
                    calibrationView = null
                    arrowCanvasView?.setBoardRect(boardLeft, boardTop, boardRight, boardBottom, isBlackPerspective)
                    reasonText?.text = "Calibrated (${boardLeft.toInt()},${boardTop.toInt()})→(${boardRight.toInt()},${boardBottom.toInt()}). Tap ▶ Start!"
                }
            }
            true
        }

        calibrationView = overlay
        windowManager.addView(overlay, params)
    }

    // 4. Native ARM64 Stockfish 19 UCI Engine
    private fun startNativeStockfish() {
        try {
            val libPath = "${applicationInfo.nativeLibraryDir}/libstockfish19.so"
            sfProcess = ProcessBuilder(libPath).redirectErrorStream(true).start()
            sfWriter = BufferedWriter(OutputStreamWriter(sfProcess!!.outputStream))
            sfReader = BufferedReader(InputStreamReader(sfProcess!!.inputStream))

            sendUci("uci")
            sendUci("setoption name Hash value 16")
            sendUci("isready")

            Thread {
                val candidates = mutableMapOf<Int, CandidateMove>()
                try {
                    while (true) {
                        val line = sfReader?.readLine() ?: break
                        if (line == "readyok") {
                            isEngineReady = true
                        } else if (line.startsWith("info") && line.contains(" pv ")) {
                            val mpv = Regex("\\bmultipv (\\d+)").find(line)?.groupValues?.get(1)?.toIntOrNull() ?: 1
                            val pvMatch = Regex("\\bpv ([a-h][1-8][a-h][1-8][qrbn]?)(?:\\s+([a-h][1-8][a-h][1-8][qrbn]?))?").find(line)
                            val cpMatch = Regex("score cp (-?\\d+)").find(line)?.groupValues?.get(1)?.toIntOrNull()
                            val mateMatch = Regex("score mate (-?\\d+)").find(line)?.groupValues?.get(1)?.toIntOrNull()
                            if (pvMatch != null) {
                                val cp = when {
                                    mateMatch != null -> if (mateMatch > 0) 10000 - mateMatch else -10000 - mateMatch
                                    cpMatch != null -> cpMatch
                                    else -> 0
                                }
                                candidates[mpv] = CandidateMove(
                                    move = pvMatch.groupValues[1],
                                    reply = pvMatch.groupValues.getOrNull(2)?.takeIf { it.isNotEmpty() },
                                    cp = cp,
                                    mate = mateMatch
                                )
                            }
                        } else if (line.startsWith("bestmove")) {
                            isEngineBusy = false
                            val sorted = candidates.toSortedMap().values.toList()
                            candidates.clear()
                            if (sorted.isNotEmpty()) {
                                mainHandler.post { handleEngineResult(sorted) }
                            }
                        }
                    }
                } catch (_: Exception) {}
            }.start()
        } catch (e: Exception) {
            reasonText?.text = "Engine error: ${e.message}"
        }
    }

    private fun sendUci(cmd: String) {
        try {
            sfWriter?.write("$cmd\n")
            sfWriter?.flush()
        } catch (_: Exception) {}
    }

    private fun startBoardLoop() {
        arrowCanvasView?.setBoardRect(boardLeft, boardTop, boardRight, boardBottom, isBlackPerspective)
        lastBoardHash = ""
        scanRunnable = object : Runnable {
            override fun run() {
                if (!isRunning) return
                captureAndAnalyzeBoard()
                mainHandler.postDelayed(this, 500)
            }
        }
        mainHandler.post(scanRunnable!!)
    }

    private fun stopBoardLoop() {
        scanRunnable?.let { mainHandler.removeCallbacks(it) }
    }

    // 5. Screen Frame Capture -> 8x8 Square Sampler
    private fun captureAndAnalyzeBoard() {
        if (isEngineBusy) return
        if (imageReader == null) {
            reasonText?.text = "Screen capture not active—relaunch from app."
            return
        }
        val image = imageReader?.acquireLatestImage()
        if (image == null) {
            reasonText?.text = "Waiting for screen frame..."
            return
        }
        try {
            val plane = image.planes[0]
            val buffer = plane.buffer
            val pixelStride = plane.pixelStride
            val rowStride = plane.rowStride
            val rowPadding = rowStride - pixelStride * screenW

            val bitmap = Bitmap.createBitmap(screenW + rowPadding / pixelStride, screenH, Bitmap.Config.ARGB_8888)
            bitmap.copyPixelsFromBuffer(buffer)

            val scanResult = extractFenFromBoardBitmap(bitmap)
            bitmap.recycle()

            if (scanResult == null) {
                reasonText?.text = "Board area invalid—tap 🎯 Calib again."
                return
            }

            if (scanResult.pieceCount < 2) {
                reasonText?.text = "Scanning board (0 pieces detected—check calibration)..."
                return
            }

            if (scanResult.fen != lastBoardHash) {
                lastBoardHash = scanResult.fen
                reasonText?.text = "Detected ${scanResult.pieceCount} pcs · Calculating..."
                dispatchSearch(scanResult.fen)
            }
        } catch (e: Exception) {
            reasonText?.text = "Scan error: ${e.message}"
        } finally {
            image.close()
        }
    }

    data class BoardScanResult(val fen: String, val pieceCount: Int)

    // Samples center & edge contrast of each of the 64 calibrated squares to build FEN
    private fun extractFenFromBoardBitmap(bmp: Bitmap): BoardScanResult? {
        val bw = boardRight - boardLeft
        val bh = boardBottom - boardTop
        if (bw < 100 || bh < 100) return null
        val sqW = bw / 8f
        val sqH = bh / 8f

        val grid = Array(8) { CharArray(8) { '.' } }
        var pieceCount = 0
        var hasWhiteKing = false
        var hasBlackKing = false
        var bestWhiteRoyal = Triple(-1, -1, 0) // r, f, density
        var bestBlackRoyal = Triple(-1, -1, 0)

        for (r in 0 until 8) {
            for (f in 0 until 8) {
                val cx = (boardLeft + (f + 0.5f) * sqW).toInt().coerceIn(0, bmp.width - 1)
                val cy = (boardTop + (r + 0.5f) * sqH).toInt().coerceIn(0, bmp.height - 1)
                val cornerX = (boardLeft + (f + 0.12f) * sqW).toInt().coerceIn(0, bmp.width - 1)
                val cornerY = (boardTop + (r + 0.12f) * sqH).toInt().coerceIn(0, bmp.height - 1)

                val bgPx = bmp.getPixel(cornerX, cornerY)

                // Sample 5x5 grid around square center so hollow pieces (like Neo King/Queen) are never missed
                var fgCount = 0
                var fgLumSum = 0.0
                val stepX = max(1, (sqW * 0.08f).toInt())
                val stepY = max(1, (sqH * 0.08f).toInt())
                for (dy in -2..2) {
                    for (dx in -2..2) {
                        val px = bmp.getPixel((cx + dx * stepX).coerceIn(0, bmp.width - 1), (cy + dy * stepY).coerceIn(0, bmp.height - 1))
                        val d = abs(Color.red(px) - Color.red(bgPx)) +
                                abs(Color.green(px) - Color.green(bgPx)) +
                                abs(Color.blue(px) - Color.blue(bgPx))
                        if (d > 55) {
                            fgCount++
                            fgLumSum += (Color.red(px) * 0.299 + Color.green(px) * 0.587 + Color.blue(px) * 0.114)
                        }
                    }
                }

                if (fgCount >= 4) {
                    pieceCount++
                    val avgLum = fgLumSum / fgCount
                    val isWhitePiece = avgLum > 150.0
                    val base = when {
                        fgCount <= 9 -> 'p'
                        fgCount <= 13 -> 'n'
                        fgCount <= 16 -> 'b'
                        fgCount <= 19 -> 'r'
                        fgCount <= 22 -> 'q'
                        else -> 'k'
                    }
                    val pieceChar = if (isWhitePiece) base.uppercaseChar() else base
                    grid[r][f] = pieceChar

                    if (pieceChar == 'K') hasWhiteKing = true
                    if (pieceChar == 'k') hasBlackKing = true
                    if (isWhitePiece && fgCount > bestWhiteRoyal.third) bestWhiteRoyal = Triple(r, f, fgCount)
                    if (!isWhitePiece && fgCount > bestBlackRoyal.third) bestBlackRoyal = Triple(r, f, fgCount)
                }
            }
        }

        // Guarantee valid Stockfish FEN by promoting highest-density piece to King if crown wasn't counted as >=23
        if (!hasWhiteKing && bestWhiteRoyal.first >= 0) {
            grid[bestWhiteRoyal.first][bestWhiteRoyal.second] = 'K'
        }
        if (!hasBlackKing && bestBlackRoyal.first >= 0) {
            grid[bestBlackRoyal.first][bestBlackRoyal.second] = 'k'
        }

        val sb = StringBuilder()
        for (r in 0 until 8) {
            var empty = 0
            for (f in 0 until 8) {
                val c = grid[r][f]
                if (c == '.') {
                    empty++
                } else {
                    if (empty > 0) { sb.append(empty); empty = 0 }
                    sb.append(c)
                }
            }
            if (empty > 0) sb.append(empty)
            if (r < 7) sb.append('/')
        }

        val turn = if (isBlackPerspective) "b" else "w"
        return BoardScanResult("${sb} $turn KQkq - 0 1", pieceCount)
    }

    private fun dispatchSearch(fen: String) {
        isEngineBusy = true
        val multiPv = if (activeStyle != "best") 3 else 1
        sendUci("setoption name MultiPV value $multiPv")

        if (targetElo >= 2600 || activeStyle != "best") {
            sendUci("setoption name UCI_LimitStrength value false")
            sendUci("setoption name Skill Level value 20")
            sendUci("position fen $fen")
            sendUci("go depth $targetDepth movetime 350")
        } else if (targetElo >= 1320) {
            sendUci("setoption name UCI_LimitStrength value true")
            sendUci("setoption name UCI_Elo value $targetElo")
            sendUci("position fen $fen")
            sendUci("go depth $targetDepth movetime 350")
        } else {
            val ratio = (targetElo - 800f) / (1320f - 800f)
            val skill = (ratio * 3f).roundToInt()
            val nodes = (50 + ratio.pow(2) * 1200).roundToInt()
            sendUci("setoption name UCI_LimitStrength value false")
            sendUci("setoption name Skill Level value $skill")
            sendUci("position fen $fen")
            sendUci("go nodes $nodes")
        }
    }

    private fun handleEngineResult(candidates: List<CandidateMove>) {
        val top = candidates.first()
        val chosen = when (activeStyle) {
            "tal" -> candidates.firstOrNull { (top.cp - it.cp) <= 120 && it != top } ?: top
            "positional" -> candidates.firstOrNull { (top.cp - it.cp) <= 70 } ?: top
            "trickster" -> candidates.lastOrNull { (top.cp - it.cp) <= 110 } ?: top
            else -> top
        }

        moveText?.text = "${chosen.move.substring(0, 2)} → ${chosen.move.substring(2, 4)}"
        evalText?.text = if (top.mate != null) "M${abs(top.mate)}" else String.format("%+.1f", top.cp / 100f)
        reasonText?.text = "Style [${activeStyle.uppercase()}]: Recommends ${chosen.move}"
        threatText?.text = if (showThreat && chosen.reply != null) "⚠️ Threat / Reply: ${chosen.reply}" else ""

        arrowCanvasView?.setBoardRect(boardLeft, boardTop, boardRight, boardBottom, isBlackPerspective)
        arrowCanvasView?.setArrows(chosen.move, top.move, if (showThreat) chosen.reply else null)
    }

    override fun onDestroy() {
        stopBoardLoop()
        sfProcess?.destroy()
        virtualDisplay?.release()
        mediaProjection?.stop()
        hudView?.let { windowManager.removeView(it) }
        fabView?.let { windowManager.removeView(it) }
        arrowCanvasView?.let { windowManager.removeView(it) }
        calibrationView?.let { windowManager.removeView(it) }
        super.onDestroy()
    }

    data class CandidateMove(val move: String, val reply: String?, val cp: Int, val mate: Int?)

    // Custom Click-Through Canvas for Gold / Blue / Red Multi-Arrows
    class ArrowOverlayView(context: Context) : View(context) {
        private var bLeft = 0f
        private var bTop = 0f
        private var bRight = 0f
        private var bBottom = 0f
        private var flipped = false

        private var primaryMove: String? = null
        private var engineMove: String? = null
        private var threatMove: String? = null

        private val goldPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = 0xFFEAB308.toInt()
            strokeWidth = 14f
            strokeCap = Paint.Cap.ROUND
        }
        private val bluePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = 0xBB38BDF8.toInt()
            strokeWidth = 9f
            strokeCap = Paint.Cap.ROUND
        }
        private val redPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = 0xDDF87171.toInt()
            strokeWidth = 9f
            strokeCap = Paint.Cap.ROUND
            pathEffect = DashPathEffect(floatArrayOf(18f, 14f), 0f)
        }

        fun setBoardRect(l: Float, t: Float, r: Float, b: Float, isFlipped: Boolean) {
            bLeft = l; bTop = t; bRight = r; bBottom = b; flipped = isFlipped
        }

        fun setArrows(primary: String?, engineTop: String?, threat: String?) {
            primaryMove = primary
            engineMove = engineTop
            threatMove = threat
            invalidate()
        }

        fun clearArrows() {
            primaryMove = null; engineMove = null; threatMove = null
            invalidate()
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            if (bRight <= bLeft || bBottom <= bTop) return
            if (engineMove != null && engineMove != primaryMove) drawUciArrow(canvas, engineMove!!, bluePaint)
            if (threatMove != null) drawUciArrow(canvas, threatMove!!, redPaint)
            if (primaryMove != null) drawUciArrow(canvas, primaryMove!!, goldPaint)
        }

        private fun drawUciArrow(canvas: Canvas, uci: String, paint: Paint) {
            if (uci.length < 4) return
            var fx = (uci[0] - 'a') + 1
            var fy = uci[1].digitToIntOrNull() ?: return
            var tx = (uci[2] - 'a') + 1
            var ty = uci[3].digitToIntOrNull() ?: return

            if (flipped) {
                fx = 9 - fx; fy = 9 - fy
                tx = 9 - tx; ty = 9 - ty
            }

            val sqW = (bRight - bLeft) / 8f
            val sqH = (bBottom - bTop) / 8f
            val x1 = bLeft + (fx - 0.5f) * sqW
            val y1 = bTop + (8 - fy + 0.5f) * sqH
            val x2 = bLeft + (tx - 0.5f) * sqW
            val y2 = bTop + (8 - ty + 0.5f) * sqH

            val angle = Math.atan2((y2 - y1).toDouble(), (x2 - x1).toDouble())
            val headLen = 34.0
            val endX = x2 - (18.0 * Math.cos(angle)).toFloat()
            val endY = y2 - (18.0 * Math.sin(angle)).toFloat()

            canvas.drawLine(x1, y1, endX, endY, paint)

            val arrowHead = Path().apply {
                moveTo(endX, endY)
                lineTo(
                    (endX - headLen * Math.cos(angle - Math.PI / 6)).toFloat(),
                    (endY - headLen * Math.sin(angle - Math.PI / 6)).toFloat()
                )
                lineTo(
                    (endX - headLen * Math.cos(angle + Math.PI / 6)).toFloat(),
                    (endY - headLen * Math.sin(angle + Math.PI / 6)).toFloat()
                )
                close()
            }
            val fillPaint = Paint(paint).apply { style = Paint.Style.FILL; pathEffect = null }
            canvas.drawPath(arrowHead, fillPaint)
        }
    }
}
