package com.astrbot.chat;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {
    private static final int REQ_FILE_CHOOSER = 1001;
    private static final String PREFS_NAME = "webchat";
    private static final String PREF_SERVER_URL = "server_url";

    private String homeUrl;
    private String homeHost;
    private String homeOrigin;
    // Bundled assets are tiny; keep them in memory so repeated launches do not
    // hit the APK zip on every request.
    private final Map<String, byte[]> assetCache = new HashMap<>();
    private int interceptCount = 0;
    private long pageStartAt = 0;
    private long lastPageMs = -1;
    private WebView webView;
    private ProgressBar progressBar;
    private LinearLayout errorView;
    private ValueCallback<Uri[]> filePathCallback;
    private SharedPreferences prefs;
    private AlertDialog serverDialog;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        Window window = getWindow();
        window.setStatusBarColor(0xFFF2F3F5);
        window.setNavigationBarColor(0xFFFFFFFF);
        setLightBars(false);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFFF2F3F5);

        webView = new WebView(this);
        webView.setBackgroundColor(0xFFF2F3F5);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebView.setWebContentsDebuggingEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setDefaultTextEncodingName("utf-8");
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setUserAgentString(settings.getUserAgentString() + " AstrBotChat/1.0");

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new WebBridge(), "AstrBotApp");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUri(Uri.parse(url));
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUri(request.getUrl());
            }

            /**
             * The UI ships inside the APK: page shells and /static/* are served
             * from assets/www, everything else (API, uploads) still hits the
             * server. Same origin is kept, so cookie auth keeps working.
             */
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                try {
                    if (homeOrigin == null || request.getUrl() == null) return null;
                    if (!"GET".equalsIgnoreCase(request.getMethod())) return null;
                    Uri uri = request.getUrl();
                    String origin = uri.getScheme() + "://" + uri.getAuthority();
                    if (!homeOrigin.equals(origin)) return null;
                    return serveLocalAsset(uri.getPath());
                } catch (Exception error) {
                    return null;
                }
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                pageStartAt = SystemClock.elapsedRealtime();
                hideError();
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                if (pageStartAt > 0) {
                    lastPageMs = SystemClock.elapsedRealtime() - pageStartAt;
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (progressBar != null) {
                    progressBar.setVisibility(View.GONE);
                }
                CookieManager.getInstance().flush();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showError();
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (progressBar == null) return;
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams params
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("image/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(Intent.createChooser(intent, "选择图片"), REQ_FILE_CHOOSER);
                } catch (ActivityNotFoundException exception) {
                    filePathCallback = null;
                    callback.onReceiveValue(null);
                    Toast.makeText(MainActivity.this, "没有可用的图片选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
                return true;
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgressTintList(ColorStateList.valueOf(0xFF12B7F5));
        FrameLayout.LayoutParams progressParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(2),
                Gravity.TOP
        );
        root.addView(progressBar, progressParams);

        errorView = buildErrorView();
        errorView.setVisibility(View.GONE);
        root.addView(errorView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        setContentView(root);
        String savedUrl = prefs.getString(PREF_SERVER_URL, "").trim();
        if (savedUrl.isEmpty()) {
            showServerDialog(true);
        } else {
            loadServer(savedUrl);
        }
    }

    private String normalizeServerUrl(String input) {
        if (input == null) return null;
        String value = input.trim();
        if (value.isEmpty()) return null;
        if (!value.startsWith("http://") && !value.startsWith("https://")) {
            value = "http://" + value;
        }
        Uri uri = Uri.parse(value);
        String host = uri.getHost();
        if (host == null || host.trim().isEmpty()) return null;
        return value;
    }

    private void loadServer(String url) {
        String normalized = normalizeServerUrl(url);
        if (normalized == null) {
            showServerDialog(false);
            return;
        }
        homeUrl = chatUrl(normalized);
        Uri parsed = Uri.parse(homeUrl);
        homeHost = parsed.getHost() == null ? "" : parsed.getHost();
        homeOrigin = parsed.getScheme() + "://" + parsed.getAuthority();
        hideError();
        webView.loadUrl(homeUrl);
    }

    /**
     * The shell only exposes the chat page; welcome/logs/settings are web-only.
     * A path typed by the user (e.g. behind a sub-path reverse proxy) is kept.
     */
    private String chatUrl(String baseUrl) {
        Uri uri = Uri.parse(baseUrl);
        String path = uri.getPath();
        if (path == null || path.isEmpty() || "/".equals(path)) {
            return baseUrl.replaceAll("/+$", "") + "/chat";
        }
        return baseUrl;
    }

    private static String mimeFor(String name) {
        if (name.endsWith(".js")) return "application/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".html")) return "text/html";
        if (name.endsWith(".svg")) return "image/svg+xml";
        if (name.endsWith(".png")) return "image/png";
        if (name.endsWith(".woff2")) return "font/woff2";
        if (name.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    private WebResourceResponse serveLocalAsset(String rawPath) {
        if (rawPath == null || rawPath.isEmpty()) return null;
        String path = rawPath.replaceAll("/{2,}", "/");
        String asset;
        boolean hashed = false;
        if ("/".equals(path)
                || "/index.html".equals(path)
                || path.endsWith("/chat")
                || path.endsWith("/logs")
                || path.endsWith("/settings")) {
            asset = "www/index.html";
        } else {
            int index = path.indexOf("/static/");
            if (index < 0) return null;
            String relative = path.substring(index + "/static/".length());
            if (relative.isEmpty() || relative.contains("..")) return null;
            asset = "www/" + relative;
            hashed = relative.contains("/assets/");
        }
        try {
            byte[] body = assetCache.get(asset);
            if (body == null) {
                InputStream stream = getAssets().open(asset);
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                byte[] chunk = new byte[8192];
                int read;
                while ((read = stream.read(chunk)) > 0) {
                    buffer.write(chunk, 0, read);
                }
                stream.close();
                body = buffer.toByteArray();
                assetCache.put(asset, body);
            }
            String mime = mimeFor(asset);
            String charset = mime.startsWith("text/") || mime.contains("javascript") ? "utf-8" : null;
            Map<String, String> headers = new HashMap<>();
            headers.put("Content-Length", String.valueOf(body.length));
            headers.put(
                    "Cache-Control",
                    hashed ? "public, max-age=31536000, immutable" : "no-cache");
            interceptCount++;
            return new WebResourceResponse(
                    mime, charset, 200, "OK", headers, new ByteArrayInputStream(body));
        } catch (IOException error) {
            return null;
        }
    }

    private void showServerDialog(boolean firstRun) {
        if (serverDialog != null && serverDialog.isShowing()) return;

        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setPadding(dp(24), dp(8), dp(24), 0);

        TextView tip = new TextView(this);
        tip.setText("参考：http://192.168.1.10:8090/  ·  换网段后只改主机即可");
        tip.setTextColor(0xFF999999);
        tip.setTextSize(12);
        tip.setPadding(0, 0, 0, dp(4));
        container.addView(tip);

        CheckBox https = new CheckBox(this);
        https.setText("使用 HTTPS");
        https.setTextColor(0xFF1F2329);
        https.setTextSize(13);
        container.addView(https);

        EditText host = new EditText(this);
        host.setHint("192.168.1.10 或 chat.example.com");
        styleField(host);
        host.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);

        EditText port = new EditText(this);
        port.setHint("8090");
        styleField(port);
        port.setInputType(InputType.TYPE_CLASS_NUMBER);

        EditText pathInput = new EditText(this);
        pathInput.setHint("留空即可，反向代理到子路径时才填");
        styleField(pathInput);
        pathInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);

        addLabeled(container, "主机（IP 或域名）", host);
        addLabeled(container, "端口（WebChat 网页端口，默认 8090）", port);
        addLabeled(container, "路径（一般留空）", pathInput);

        String saved = prefs.getString(PREF_SERVER_URL, "");
        if (saved.isEmpty()) {
            port.setText("8090");
        } else {
            Uri uri = Uri.parse(saved);
            https.setChecked("https".equalsIgnoreCase(uri.getScheme()));
            host.setText(uri.getHost() == null ? "" : uri.getHost());
            if (uri.getPort() > 0) port.setText(String.valueOf(uri.getPort()));
            String savedPath = uri.getPath();
            if (savedPath != null && !savedPath.equals("/")) pathInput.setText(savedPath);
        }

        AlertDialog.Builder builder = new AlertDialog.Builder(this)
                .setTitle(firstRun ? "连接你的服务器" : "修改服务器地址")
                .setMessage("反向 WS 端口（6199）由服务端配置，这里只填网页端口")
                .setView(container)
                .setPositiveButton("连接", null)
                .setNegativeButton(firstRun ? "退出" : "取消", (dialog, which) -> {
                    if (firstRun) finish();
                });
        builder.setCancelable(!firstRun);
        serverDialog = builder.create();
        serverDialog.setOnShowListener(dialog -> {
            serverDialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
                String raw = host.getText().toString().trim();
                if (raw.isEmpty()) {
                    host.setError("请输入主机地址（IP 或域名）");
                    return;
                }
                String candidate;
                if (raw.startsWith("http://") || raw.startsWith("https://")) {
                    // 允许直接粘贴完整地址
                    candidate = normalizeServerUrl(raw);
                } else {
                    candidate = buildServerUrl(
                            https.isChecked(),
                            raw,
                            port.getText().toString(),
                            pathInput.getText().toString()
                    );
                }
                if (candidate == null) {
                    host.setError("地址无效：请检查主机与端口（1-65535）");
                    return;
                }
                prefs.edit().putString(PREF_SERVER_URL, candidate).apply();
                serverDialog.dismiss();
                loadServer(candidate);
            });
            host.requestFocus();
            if (serverDialog.getWindow() != null) {
                serverDialog.getWindow().setSoftInputMode(
                        WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE
                );
            }
        });
        serverDialog.show();
    }

    private void styleField(EditText field) {
        field.setTextColor(0xFF1F2329);
        field.setHintTextColor(0xFF999999);
        field.setTextSize(15);
        field.setSingleLine(true);
    }

    private void addLabeled(LinearLayout parent, String text, View field) {
        TextView label = new TextView(this);
        label.setText(text);
        label.setTextColor(0xFF666666);
        label.setTextSize(12);
        LinearLayout.LayoutParams labelParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        labelParams.topMargin = dp(10);
        parent.addView(label, labelParams);
        parent.addView(field, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));
    }

    /** Build a base URL from the individual fields; null when the port is invalid. */
    private String buildServerUrl(boolean https, String host, String port, String path) {
        String scheme = https ? "https" : "http";
        String value = host.trim();
        if (value.isEmpty()) return null;

        int portNumber = 0;
        String portText = port == null ? "" : port.trim();
        if (!portText.isEmpty()) {
            try {
                portNumber = Integer.parseInt(portText);
            } catch (NumberFormatException exception) {
                return null;
            }
            if (portNumber < 1 || portNumber > 65535) return null;
        }

        String suffix = path == null ? "" : path.trim();
        if (!suffix.isEmpty() && !suffix.startsWith("/")) suffix = "/" + suffix;

        StringBuilder url = new StringBuilder(scheme).append("://").append(value);
        if (portNumber > 0) url.append(':').append(portNumber);
        url.append(suffix.isEmpty() ? "/" : suffix);
        return url.toString();
    }

    private boolean handleUri(Uri uri) {
        if (uri == null) return true;
        String scheme = uri.getScheme();
        boolean isHttp = "http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme);
        if (isHttp && homeHost.equals(uri.getHost())) {
            return false;
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
            Toast.makeText(this, "无法打开链接", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private LinearLayout buildErrorView() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(0xFFF2F3F5);
        layout.setPadding(dp(32), dp(32), dp(32), dp(32));

        TextView title = new TextView(this);
        title.setText("无法连接服务器");
        title.setTextColor(0xFF1F2329);
        title.setTextSize(18);
        title.setGravity(Gravity.CENTER);
        title.setTypeface(null, android.graphics.Typeface.BOLD);

        TextView hint = new TextView(this);
        hint.setText("请检查网络后重试");
        hint.setTextColor(0xFF999999);
        hint.setTextSize(13);
        hint.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams hintParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        hintParams.topMargin = dp(8);

        Button retry = new Button(this);
        retry.setText("重试");
        retry.setTextColor(Color.WHITE);
        retry.setTextSize(14);
        retry.setAllCaps(false);
        GradientDrawable buttonBackground = new GradientDrawable();
        buttonBackground.setColor(0xFF12B7F5);
        buttonBackground.setCornerRadius(dp(8));
        retry.setBackground(buttonBackground);
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(dp(120), dp(44));
        buttonParams.topMargin = dp(20);
        retry.setLayoutParams(buttonParams);
        retry.setOnClickListener(v -> {
            hideError();
            if (homeUrl == null || homeUrl.isEmpty()) {
                showServerDialog(false);
            } else {
                webView.loadUrl(homeUrl);
            }
        });

        Button changeServer = new Button(this);
        changeServer.setText("修改服务器地址");
        changeServer.setTextColor(0xFF12B7F5);
        changeServer.setTextSize(13);
        changeServer.setAllCaps(false);
        changeServer.setBackgroundColor(Color.TRANSPARENT);
        LinearLayout.LayoutParams changeParams = new LinearLayout.LayoutParams(dp(160), dp(40));
        changeParams.topMargin = dp(2);
        changeServer.setLayoutParams(changeParams);
        changeServer.setOnClickListener(v -> showServerDialog(false));

        layout.addView(title);
        layout.addView(hint, hintParams);
        layout.addView(retry, buttonParams);
        layout.addView(changeServer, changeParams);
        return layout;
    }

    private void showError() {
        runOnUiThread(() -> {
            if (errorView != null) errorView.setVisibility(View.VISIBLE);
            if (progressBar != null) progressBar.setVisibility(View.GONE);
        });
    }

    private void hideError() {
        runOnUiThread(() -> {
            if (errorView != null) errorView.setVisibility(View.GONE);
        });
    }

    private void setLightBars(boolean dark) {
        Window window = getWindow();
        int background = dark ? 0xFF1B1B1F : 0xFFF2F3F5;
        int navigation = dark ? 0xFF1B1B1F : 0xFFFFFFFF;
        window.setStatusBarColor(background);
        window.setNavigationBarColor(navigation);

        int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE;
        if (!dark) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        }
        window.getDecorView().setSystemUiVisibility(flags);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private class WebBridge {
        @JavascriptInterface
        public void setDarkMode(boolean dark) {
            runOnUiThread(() -> setLightBars(dark));
        }

        @JavascriptInterface
        public void openServerSettings() {
            runOnUiThread(() -> showServerDialog(false));
        }

        /** Build id of the bundled UI (assets/www/asset-version.txt). */
        @JavascriptInterface
        public String getAssetVersion() {
            try (InputStream stream = getAssets().open("www/asset-version.txt")) {
                byte[] buffer = new byte[64];
                int read = stream.read(buffer);
                return read > 0 ? new String(buffer, 0, read, "UTF-8").trim() : "";
            } catch (Exception error) {
                return "";
            }
        }

        /** Installed APK versionName, shown next to the server version. */
        @JavascriptInterface
        public String getAppVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception error) {
                return "";
            }
        }

        /** Startup diagnostics shown on the settings page. */
        @JavascriptInterface
        public String getDiagnostics() {
            try {
                org.json.JSONObject json = new org.json.JSONObject();
                json.put("pageMs", lastPageMs);
                json.put("intercepts", interceptCount);
                json.put("assetVersion", getAssetVersion());
                return json.toString();
            } catch (Exception error) {
                return "{}";
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE_CHOOSER) {
            if (filePathCallback == null) return;
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        CookieManager.getInstance().flush();
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
