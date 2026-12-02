private fun injectEvalPulse(view: WebView?) {
    try {
        val inputStream = assets.open("overlay.js")
        val jsCode = BufferedReader(InputStreamReader(inputStream)).use { it.readText() }
        view?.evaluateJavascript(jsCode, null)
    } catch (e: Exception) {
        e.printStackTrace()
    }
}
