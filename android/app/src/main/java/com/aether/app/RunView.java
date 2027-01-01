package com.aether.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.util.AttributeSet;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The transcript: the approved run page (assets/runview) in a WebView. The app
 * sends it real events; it never receives invented ones. Only the local asset
 * page is ever loaded, so the JavaScript bridge is not reachable from the web.
 */
public final class RunView extends FrameLayout {

    interface Host {
        void onRetry(String key);
        void onCopy(String key);
        void onOpenUrl(String url);
        void onSaveMedia(String url);
        /** The renderer died and was replaced: the transcript must be re-sent. */
        void onPageLost();
    }

    private static final String PAGE = "file:///android_asset/runview/index.html";

    private Host host;
    private WebView web;
    private boolean ready;
    private boolean scheduled;
    private JSONArray pending = new JSONArray();

    public RunView(Context context, AttributeSet attrs) {
        super(context, attrs);
        create();
    }

    void setHost(Host host) { this.host = host; }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void create() {
        ready = false;
        web = new WebView(getContext());
        web.setBackgroundColor(getContext().getColor(R.color.aether_bg));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowContentAccess(false);
        s.setAllowFileAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setTextZoom(Math.round(getResources().getConfiguration().fontScale * 100));
        web.addJavascriptInterface(new Bridge(), "AetherNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (host != null && request.hasGesture()
                        && (url.startsWith("https://") || url.startsWith("http://"))) {
                    host.onOpenUrl(url);
                }
                return true;    // the transcript page is never navigated away from
            }

            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                removeView(view);
                view.destroy();
                pending = new JSONArray();
                create();
                if (host != null) host.onPageLost();
                return true;
            }
        });
        addView(web, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        web.loadUrl(PAGE);
    }

    // ------------------------------------------------------------ operations

    void clear() { op("clear", new JSONObject()); }

    void prefs(boolean activity, boolean animations) {
        /* Follow the colour the rest of the screen actually resolved to. */
        int bg = getContext().getColor(R.color.aether_bg);
        boolean light = Color.red(bg) + Color.green(bg) + Color.blue(bg) > 3 * 128;
        JSONObject o = new JSONObject();
        try {
            o.put("light", light).put("activity", activity).put("animations", animations);
        } catch (Exception ignored) { }
        op("prefs", o);
    }

    void user(String text, JSONArray attachments, boolean instant) {
        JSONObject o = new JSONObject();
        try {
            o.put("text", text).put("attachments", attachments).put("instant", instant);
        } catch (Exception ignored) { }
        op("user", o);
    }

    void fact(String key, JSONObject fact, boolean instant) {
        JSONObject o = new JSONObject();
        try {
            o.put("key", key).put("fact", fact).put("instant", instant);
        } catch (Exception ignored) { }
        op("fact", o);
    }

    /** Elapsed time shown while the engine is silent (for example while waking). */
    void waiting(String text) {
        if (ready) {
            web.evaluateJavascript("document.getElementById('nowStep').textContent="
                    + JSONObject.quote(text), null);
        }
    }

    /** Must be called on the UI thread. Bursts are delivered once per frame. */
    private void op(String name, JSONObject o) {
        try { o.put("op", name); } catch (Exception ignored) { }
        pending.put(o);
        schedule();
    }

    private void schedule() {
        if (!ready || scheduled) return;
        scheduled = true;
        postDelayed(() -> {
            scheduled = false;
            if (!ready || pending.length() == 0) return;
            String batch = pending.toString();
            pending = new JSONArray();
            web.evaluateJavascript("AetherApp.apply(" + batch + ")", null);
        }, 16);
    }

    void destroy() {
        ready = false;
        removeView(web);
        web.destroy();
    }

    private final class Bridge {
        @JavascriptInterface public void ready() {
            post(() -> { ready = true; schedule(); });
        }
        @JavascriptInterface public void retry(String key) {
            post(() -> { if (host != null) host.onRetry(key); });
        }
        @JavascriptInterface public void copy(String key) {
            post(() -> { if (host != null) host.onCopy(key); });
        }
        @JavascriptInterface public void openUrl(String url) {
            post(() -> {
                if (host != null && url != null
                        && (url.startsWith("https://") || url.startsWith("http://"))) host.onOpenUrl(url);
            });
        }
        @JavascriptInterface public void save(String url) {
            post(() -> { if (host != null) host.onSaveMedia(url); });
        }
    }
}
