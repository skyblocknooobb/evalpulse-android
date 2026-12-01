package com.evalpulse.overlay

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {

    private val screenCaptureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val svcIntent = Intent(this, OverlayService::class.java).apply {
                putExtra("RESULT_CODE", result.resultCode)
                putExtra("DATA", result.data)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svcIntent)
            } else {
                startService(svcIntent)
            }
            Toast.makeText(this, "EvalPulse Overlay started! Open Chess.com app.", Toast.LENGTH_LONG).show()
            moveTaskToBack(true)
        } else {
            Toast.makeText(this, "Screen capture permission is needed to read the board.", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(56, 96, 56, 56)
            setBackgroundColor(0xFF12131A.toInt())
        }

        val title = TextView(this).apply {
            text = "⚡ EvalPulse Overlay v1.0"
            textSize = 24f
            setTextColor(0xFFEAB308.toInt())
        }

        val desc = TextView(this).apply {
            text = "\nFloats over the Chess.com Android app with Stockfish 19 NNUE, 2-Corner Tap Calibration, Multi-Arrows, and 5 Playstyles.\n\n1. Grant 'Display over other apps'.\n2. Tap Launch Overlay & allow screen capture.\n3. Open Chess.com, tap 'Calibrate', and tap top-left (a8) then bottom-right (h1) of the board.\n"
            textSize = 14f
            setTextColor(0xFFF3F4F6.toInt())
        }

        val btnLaunch = Button(this).apply {
            text = "▶ Launch Floating Overlay"
            setBackgroundColor(0xFFEAB308.toInt())
            setTextColor(0xFF12131A.toInt())
            setOnClickListener { checkPermissionsAndStart() }
        }

        val btnStop = Button(this).apply {
            text = "■ Stop Overlay"
            setBackgroundColor(0xFFDC2626.toInt())
            setTextColor(0xFFFFFFFF.toInt())
            setOnClickListener {
                stopService(Intent(this@MainActivity, OverlayService::class.java))
                Toast.makeText(this@MainActivity, "Overlay stopped", Toast.LENGTH_SHORT).show()
            }
        }

        layout.addView(title)
        layout.addView(desc)
        layout.addView(btnLaunch)
        layout.addView(TextView(this).apply { text = " " })
        layout.addView(btnStop)
        setContentView(layout)
    }

    private fun checkPermissionsAndStart() {
        if (!Settings.canDrawOverlays(this)) {
            Toast.makeText(this, "Enable 'Display over other apps' for EvalPulse", Toast.LENGTH_LONG).show()
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:$packageName")
            )
            startActivity(intent)
            return
        }

        val projManager = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        screenCaptureLauncher.launch(projManager.createScreenCaptureIntent())
    }
}
