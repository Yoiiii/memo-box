package cn.shawyoi.memobox;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.util.Base64;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int MAX_SHARE_FILE_BYTES = 25 * 1024 * 1024; // 单文件最大 25MB

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        handleShareIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleShareIntent(intent);
    }

    private void handleShareIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return;
        }

        new Thread(() -> {
            try {
                JSONObject payload = new JSONObject();
                String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
                if (sharedText != null && !sharedText.isEmpty()) {
                    payload.put("text", sharedText);
                }

                JSONArray filesArr = new JSONArray();
                if (Intent.ACTION_SEND.equals(action)) {
                    Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                    if (uri != null) {
                        JSONObject fileObj = readUriToJson(uri, intent.getType());
                        if (fileObj != null) filesArr.put(fileObj);
                    }
                } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                    ArrayList<Uri> uris = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                    if (uris != null) {
                        for (Uri uri : uris) {
                            JSONObject fileObj = readUriToJson(uri, intent.getType());
                            if (fileObj != null) filesArr.put(fileObj);
                        }
                    }
                }

                if (filesArr.length() > 0) {
                    payload.put("files", filesArr);
                }

                if (payload.length() > 0) {
                    dispatchToWeb(payload.toString());
                }
            } catch (Exception ignored) {
            }
        }).start();
    }

    private JSONObject readUriToJson(Uri uri, String fallbackMime) {
        try {
            String mime = getContentResolver().getType(uri);
            if (mime == null || mime.isEmpty()) {
                mime = (fallbackMime != null && !fallbackMime.equals("*/*")) ? fallbackMime : "application/octet-stream";
            }
            String name = queryDisplayName(uri);
            if (name == null || name.isEmpty()) {
                String ext = mime.contains("/") ? mime.substring(mime.indexOf('/') + 1) : "bin";
                name = "shared_" + System.currentTimeMillis() + "." + ext;
            }

            InputStream in = getContentResolver().openInputStream(uri);
            if (in == null) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int len;
            int total = 0;
            while ((len = in.read(buf)) != -1) {
                total += len;
                if (total > MAX_SHARE_FILE_BYTES) {
                    in.close();
                    return null;
                }
                out.write(buf, 0, len);
            }
            in.close();

            String b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            JSONObject obj = new JSONObject();
            obj.put("name", name);
            obj.put("mime", mime);
            obj.put("base64", b64);
            return obj;
        } catch (Exception e) {
            return null;
        }
    }

    private String queryDisplayName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return cursor.getString(idx);
            }
        } catch (Exception ignored) {
        }
        String last = uri.getLastPathSegment();
        return last != null ? last : "";
    }

    private void dispatchToWeb(final String jsonStr) {
        Handler main = new Handler(Looper.getMainLooper());
        Runnable send = () -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                String js = "window.__MEMOBOX_PENDING_SHARE__ = " + jsonStr + ";"
                    + "window.dispatchEvent(new CustomEvent('memobox:shared', { detail: " + jsonStr + " }));";
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        };
        main.postDelayed(send, 1000);
    }
}
