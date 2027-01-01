package com.asifxdroid.dailyora.updater;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

@CapacitorPlugin(name = "DailyOraUpdater")
public class DailyOraUpdaterPlugin extends Plugin {

    private File apkFile() {
        File dir = new File(getContext().getCacheDir(), "updates");
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, "daily-ora-update.apk");
    }

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < 26
                || getContext().getPackageManager().canRequestPackageInstalls();
    }

    private void emit(String state, long done, long total, String message) {
        JSObject data = new JSObject();
        data.put("state", state);
        data.put("downloaded", done);
        data.put("total", total);
        data.put("percent", total > 0 ? (int) Math.min(100, done * 100 / total) : -1);
        if (message != null) data.put("message", message);
        notifyListeners("updateProgress", data);
    }

    @PluginMethod
    public void getVersion(PluginCall call) {
        try {
            PackageInfo info = getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0);
            JSObject ret = new JSObject();
            ret.put("versionName", info.versionName);
            ret.put("versionCode", Build.VERSION.SDK_INT >= 28
                    ? info.getLongVersionCode() : info.versionCode);
            File apk = apkFile();
            ret.put("hasDownloadedUpdate", apk.exists() && apk.length() > 0);
            ret.put("canInstall", canInstall());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not read app version", e);
        }
    }

    @PluginMethod
    public void requestInstallPermission(PluginCall call) {
        if (canInstall()) {
            JSObject ret = new JSObject();
            ret.put("canInstall", true);
            call.resolve(ret);
            return;
        }
        try {
            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName()));
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(settings);
            JSObject ret = new JSObject();
            ret.put("canInstall", false);
            ret.put("openedSettings", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not open install permission settings", e);
        }
    }

    @PluginMethod
    public void installDownloaded(PluginCall call) {
        File apk = apkFile();
        if (!apk.exists() || apk.length() == 0) {
            call.reject("No downloaded update found. Tap Retry to download it again.");
            return;
        }
        if (!canInstall()) {
            JSObject ret = new JSObject();
            ret.put("needsPermission", true);
            call.resolve(ret);
            return;
        }
        try {
            launchInstaller(apk);
            JSObject ret = new JSObject();
            ret.put("installing", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Download finished, but Android could not open the installer: "
                    + e.getMessage(), e);
        }
    }

    private void launchInstaller(File apk) {
        Uri uri = FileProvider.getUriForFile(getContext(),
                getContext().getPackageName() + ".fileprovider", apk);
        Intent install = new Intent(Intent.ACTION_INSTALL_PACKAGE);
        install.setData(uri);
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(install);
        } catch (ActivityNotFoundException e) {
            Intent view = new Intent(Intent.ACTION_VIEW);
            view.setDataAndType(uri, "application/vnd.android.package-archive");
            view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                    | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(view);
        }
        emit("installing", apk.length(), apk.length(), null);
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Update link missing. Close this and reopen Daily Ora to check again.");
            return;
        }
        if (!canInstall()) {
            JSObject ret = new JSObject();
            ret.put("needsPermission", true);
            call.resolve(ret);
            return;
        }
        call.setKeepAlive(true);
        new Thread(() -> {
            File apk = apkFile();
            File part = new File(apk.getParentFile(), "daily-ora-update.apk.part");
            try {
                emit("downloading", 0, -1, null);
                HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(60000);
                conn.setRequestProperty("Accept", "application/vnd.android.package-archive");
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    throw new IllegalStateException("server replied " + code);
                }
                long total = conn.getContentLengthLong();
                long done = 0;
                int lastPercent = -1;
                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(part)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        done += n;
                        int percent = total > 0 ? (int) (done * 100 / total) : -1;
                        if (percent != lastPercent) {
                            lastPercent = percent;
                            emit("downloading", done, total, null);
                        }
                    }
                    out.flush();
                }
                if (done == 0 || (total > 0 && done != total)) {
                    throw new IllegalStateException("download was incomplete ("
                            + done + " of " + total + " bytes)");
                }
                try (FileInputStream head = new FileInputStream(part)) {
                    if (head.read() != 'P' || head.read() != 'K') {
                        throw new IllegalStateException("downloaded file was not an app package");
                    }
                }
                if (apk.exists()) apk.delete();
                if (!part.renameTo(apk)) {
                    throw new IllegalStateException("could not save the downloaded update");
                }
                emit("downloaded", done, total > 0 ? total : done, null);
                launchInstaller(apk);
                JSObject ret = new JSObject();
                ret.put("installing", true);
                ret.put("bytes", done);
                call.resolve(ret);
            } catch (Exception e) {
                part.delete();
                String message = "Download failed: " + e.getMessage()
                        + ". Check your connection, then tap Retry.";
                emit("error", 0, -1, message);
                call.reject(message, e);
            } finally {
                call.setKeepAlive(false);
            }
        }).start();
    }
}
