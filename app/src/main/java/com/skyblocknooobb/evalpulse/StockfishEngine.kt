package com.skyblocknooobb.evalpulse

import android.util.Log
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter

/** Owns the Stockfish child process, its reader thread and the [UciSession] that filters its output. */
class StockfishEngine(private val libraryPath: String, private val onLine: (String) -> Unit) {
    private var process: Process? = null
    private var writer: BufferedWriter? = null
    private var reader: Thread? = null
    private var session: UciSession? = null

    @Volatile var available: Boolean = false
        private set

    @Synchronized
    fun start() {
        if (process != null) return
        val file = File(libraryPath)
        if (!file.exists()) {
            Log.w(TAG, "Stockfish binary not found at $libraryPath")
            return
        }
        try {
            val p = ProcessBuilder(libraryPath).redirectErrorStream(true).start()
            process = p
            writer = BufferedWriter(OutputStreamWriter(p.outputStream))
            session = UciSession(send = ::write, forward = onLine)
            reader = Thread({
                try {
                    BufferedReader(InputStreamReader(p.inputStream)).use { r ->
                        while (true) {
                            val line = r.readLine() ?: break
                            session?.onEngineLine(line)
                        }
                    }
                } catch (e: Exception) {
                    Log.d(TAG, "Engine reader stopped: ${e.message}")
                } finally {
                    available = false
                }
            }, "stockfish-reader").apply { isDaemon = true; start() }
            write("uci")
            write("setoption name Hash value 32")
            write("setoption name Threads value 2")
            write("isready")
            available = true
        } catch (e: Exception) {
            Log.e(TAG, "Could not start Stockfish", e)
            stop()
        }
    }

    fun search(fen: String, depth: Int, multiPv: Int, elo: Int) {
        if (available) session?.requestSearch(fen, depth, multiPv, elo)
    }

    fun cancel() { session?.stop() }

    fun setOption(command: String) { if (available) write(command) }

    @Synchronized
    private fun write(cmd: String) {
        try {
            writer?.apply { write(cmd); newLine(); flush() }
        } catch (e: Exception) {
            Log.d(TAG, "Write failed: ${e.message}")
        }
    }

    @Synchronized
    fun stop() {
        available = false
        try { writer?.apply { write("quit"); newLine(); flush() } } catch (_: Exception) {}
        process?.destroy()
        process = null; writer = null; session = null
        reader?.interrupt(); reader = null
    }

    private companion object { const val TAG = "StockfishEngine" }
}
