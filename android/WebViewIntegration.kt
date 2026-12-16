package com.example.wording

import android.annotation.SuppressLint
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/**
 * Minimal Android WebView host for dist/wording.js.
 *
 * - Copy `dist/wording.js` into app/src/main/assets/wording.js.
 * - This activity injects it after page load and exposes `WordingNative.complete`
 *   so the page's fetch/CORS rules do not block model calls.
 * - The user can tap the floating "W" badge in the page to set base URL, API key and model
 *   (stored in the page's localStorage), or override via __WORDING_CONFIG__.
 */
class WordingWebViewActivity : AppCompatActivity() {
    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        setContentView(webView)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.addJavascriptInterface(Bridge(), "WordingNative")
        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String) {
                injectWording(view)
            }
        }
        webView.loadUrl("https://example.com/")
    }

    private fun injectWording(view: WebView) {
        val js = assets.open("wording.js").bufferedReader().use { it.readText() }
        view.evaluateJavascript(js, null)
    }

    /** JS calls window.WordingNative.complete(JSON.stringify({model, messages})). */
    inner class Bridge {
        @JavascriptInterface
        fun complete(payload: String): String {
            val obj = JSONObject(payload)
            val model = obj.optString("model", "qwen3.6-flash")
            val messages = obj.getJSONArray("messages")
            val baseUrl = getSharedPreferences("wording", MODE_PRIVATE)
                .getString("baseUrl", "http://10.0.2.2:4000/v1")!!
            val apiKey = getSharedPreferences("wording", MODE_PRIVATE)
                .getString("apiKey", "")!!
            val body = JSONObject()
                .put("model", model)
                .put("messages", messages)
                .put("temperature", 0.2)
                .toString()
            val conn = (URL("${baseUrl.trimEnd('/')}/chat/completions").openConnection() as HttpURLConnection)
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            if (apiKey.isNotEmpty()) conn.setRequestProperty("Authorization", "Bearer $apiKey")
            conn.outputStream.use { it.write(body.toByteArray()) }
            val text = conn.inputStream.bufferedReader().use { it.readText() }
            val content = JSONObject(text)
                .getJSONArray("choices").getJSONObject(0)
                .getJSONObject("message").optString("content")
            return content
        }
    }
}
