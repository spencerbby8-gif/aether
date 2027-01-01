package com.aether.app;

import static org.junit.Assert.assertTrue;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.webkit.WebView;
import android.widget.EditText;

import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import com.aether.app.core.ChatMessage;
import com.aether.app.core.ChatSession;
import com.aether.app.core.ChatStore;

import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** The real activity driving the real run page: a saved run, then a real send. */
@RunWith(AndroidJUnit4.class)
public class HtmlRunViewTest {

    private static JSONObject f(String type, long at, Object... pairs) throws Exception {
        JSONObject o = new JSONObject().put("t", type).put("at", at);
        for (int i = 0; i + 1 < pairs.length; i += 2) o.put((String) pairs[i], pairs[i + 1]);
        return o;
    }

    private static String js(ChatActivity a, String script) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> out = new AtomicReference<>("");
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            View run = a.findViewById(R.id.run_view);
            WebView web = (WebView) ((RunView) run).getChildAt(0);
            web.evaluateJavascript(script, v -> { out.set(v); done.countDown(); });
        });
        done.await(10, TimeUnit.SECONDS);
        return out.get();
    }

    private static void waitFor(ChatActivity a, String condition) throws Exception {
        long until = System.currentTimeMillis() + 40_000;
        while (System.currentTimeMillis() < until) {
            String got = js(a, condition);
            android.util.Log.i("RunViewTest", "check " + got + " :: " + condition);
            if ("true".equals(got)) return;
            Thread.sleep(500);
        }
        shot("failure");
        throw new AssertionError("never true: " + condition + " page=" + js(a, "document.body.innerText"));
    }

    private static void shot(String name) throws Exception {
        Context c = ApplicationProvider.getApplicationContext();
        File dir = new File(c.getExternalFilesDir(null), "runview");
        dir.mkdirs();
        Thread.sleep(1200);
        try (FileOutputStream out = new FileOutputStream(new File(dir, name + ".png"))) {
            InstrumentationRegistry.getInstrumentation().getUiAutomation().takeScreenshot()
                    .compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out);
        }
    }

    @Test
    public void savedRunReplaysAndRealSendAnimates() throws Exception {
        Context c = ApplicationProvider.getApplicationContext();
        AetherPrefs.markDisclaimerSeen(c);
        ChatStore store = new ChatStore(new File(c.getFilesDir(), "chats"));
        ChatSession chat = store.create("Run view check");
        ChatMessage user = new ChatMessage(ChatMessage.ROLE_USER);
        user.content = "Write report.md and verify it";
        user.ts = 1000;
        chat.messages.add(user);
        ChatMessage m = new ChatMessage(ChatMessage.ROLE_ASSISTANT);
        m.ts = 1001;
        m.content = "report.md is written and verified.";
        m.addRun(f("begin", 1000));
        m.addRun(f("reason", 2000, "text", "I will write the file, then count its lines."));
        m.addRun(f("call", 5000, "name", "run_command", "args",
                new JSONObject().put("command", "cat > report.md <<'EOF'\n# Report\n- ok\nEOF\nwc -l report.md").toString()));
        m.addRun(f("result", 6000, "tool", "run_command", "ok", true, "raw", "2 report.md"));
        m.addRun(f("delta", 7000, "text", m.content));
        m.addRun(f("end", 8000, "status", "ok", "model", "Aether"));
        chat.messages.add(m);
        store.save(chat);
        AetherPrefs.lastChat(c, chat.id);

        Instrumentation in = InstrumentationRegistry.getInstrumentation();
        /* Not ActivityScenario: it waits for idle, which live animations never reach. */
        Instrumentation.ActivityMonitor monitor = in.addMonitor(ChatActivity.class.getName(), null, false);
        /* The launcher activity normally applies the theme before chat opens. */
        in.runOnMainSync(() -> AetherPrefs.applyTheme(c));
        c.startActivity(new Intent(c, ChatActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        ChatActivity a = (ChatActivity) monitor.waitForActivityWithTimeout(30_000);
        assertTrue("ChatActivity did not start", a != null);
        waitFor(a, "!!document.querySelector('.summary-block') && !!document.querySelector('.file-card')");
        assertTrue(js(a, "document.querySelector('.cmd-body').innerText").contains("wc -l"));
        shot("01-saved-run");
        js(a, "document.getElementById('transcript').scrollTop=0;Scroller.setFollow(false)");
        shot("02-saved-run-top");

        in.runOnMainSync(() -> {
            ((EditText) a.findViewById(R.id.input)).setText("hello from the emulator");
            a.findViewById(R.id.send_btn).performClick();
        });
        /* No credentials in CI: the real send path must end in the error banner. */
        waitFor(a, "!!document.querySelector('.err-banner') "
                + "&& document.getElementById('transcript').innerText.indexOf('hello from the emulator')>=0");
        js(a, "Scroller.setFollow(true);Scroller.wake()");
        Thread.sleep(1500);
        shot("03-real-send");

        /* A run in progress, fed through the same RunView the engine events use. */
        RunView run = a.findViewById(R.id.run_view);
        JSONObject think = f("reason", 2000, "text",
                "The user wants the file checked. I will list it first, then read it,\n"
                + "and only report what the command actually prints.");
        JSONObject call = f("call", 5000, "name", "run_command", "args",
                new JSONObject().put("command", "ls -la /workspace").toString());
        in.runOnMainSync(() -> {
            run.clear();
            run.user("Check my workspace", new org.json.JSONArray(), false);
            try {
                run.fact("live", f("begin", 1000), false);
            } catch (Exception e) {
                throw new AssertionError(e);
            }
            run.fact("live", think, false);
        });
        Thread.sleep(500);
        shot("04-live-thinking");
        in.runOnMainSync(() -> run.fact("live", call, false));
        waitFor(a, "!!document.querySelector('.cmd-card')");
        shot("05-live-command");
        a.finish();
    }
}
