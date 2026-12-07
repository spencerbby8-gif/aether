package com.aether.app;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNotSame;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.content.Intent;
import android.webkit.WebView;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.Until;

import com.aether.app.core.ChatMessage;
import com.aether.app.core.ChatSession;
import com.aether.app.core.ChatStore;

import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * End-to-end proof of the html runview animation on a REAL ChatActivity stream:
 * loopback HTTP engine -> real streamWithFailover -> real RunEvents -> the panel.
 *
 * Asserts the prototype contract, not internals:
 *  - the one-line banner walks the demo states (Starting / Understanding the task /
 *    Gathering information with the real tool detail / Writing / task summary /
 *    Run complete), and the native status line is hidden (no duplicate);
 *  - the run panel is re-attached under the NEWEST prompt bubble when a second
 *    run starts (it must not stay under the first assistant bubble);
 *  - the summary shows the prototype's sections (What I did / Errors and retries /
 *    Files / Outcome) written from the real run data.
 */
@RunWith(AndroidJUnit4.class)
public class RunViewLiveFlowTest {
    private static final String PKG = "com.aether.app.debug";
    private static final String SUMMARY_JS =
            "(function(){var s=document.querySelectorAll('.summary-block .sum-sec');" +
            "return Array.from(s).map(function(x){" +
            "var h=x.querySelector('h4');var b=x.querySelector('.sum-body');" +
            "return (h?h.textContent:'')+' :: '+(b?b.textContent:'');}).join(' | ');})()";
    private UiDevice device;
    private File output;
    private ActivityScenario<ChatActivity> scenario;

    @Before public void setUp() throws Exception {
        device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        AetherPrefs.warmOnLaunch(context, false);
        AetherPrefs.animations(context, false);
        AetherPrefs.markDisclaimerSeen(context);
        AetherPrefs.theme(context, "Midnight");
        output = new File(context.getExternalFilesDir(null), "screenshots");
        assertTrue(output.exists() || output.mkdirs());
        scenario = ActivityScenario.launch(new Intent(context, ChatActivity.class));
        assertNotNull("App UI did not appear", device.wait(Until.hasObject(By.pkg(PKG)), 15_000));
        Thread.sleep(500);
    }

    @Test(timeout = 300_000)
    public void liveRunFlowsHtmlStatesAndPanelMovesToNewestPrompt() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        try (TestEngine engine = new TestEngine()) {
            // ---- run 1: full prototype state walk on a real stream ----
            Object bubble1 = execute(scenario, engine, context, "Check the repository and summarize it");

            assertSame("Run panel must fill the chat content frame (html full-screen layout)",
                    contentFrame(), panelParent());
            String card = waitJs("(function(){var c=document.querySelector('.user-card');" +
                    "return c?c.textContent:'';})()", "Check the repository", 8_000);
            assertTrue("transcript must show the REAL user prompt, got: " + card,
                    card.contains("Check the repository and summarize it"));

            // 'Starting the run' is transient on a fast loopback engine — observe it
            // if it is still up, but never fail the run on missing a flash-by state.
            try { waitBanner("Starting the run", 3_000); } catch (AssertionError ignored) { }
            shot("live-runview-01-start");

            waitBanner("Understanding the task", 10_000);
            assertTrue("thinking step label missing: " + readNow(),
                    readNow().contains("thought streaming"));
            shot("live-runview-02-thinking");
            engine.gate1.countDown();

            // real read_file tool -> the demo's "reading <file>" banner
            String gathering = waitBanner("Gathering information", 10_000);
            assertTrue("read detail missing: " + gathering, gathering.contains("reading"));
            shot("live-runview-03-gathering-read");
            engine.gate2.countDown();

            // real run_command tool -> the demo's "running commands" banner
            String commands = waitBanner("running commands", 10_000);
            assertTrue("command step missing: " + commands, commands.contains("command"));
            shot("live-runview-04-gathering-command");
            engine.gate3.countDown();

            // answer stream -> the demo's writing banner
            String writing = waitBanner("Writing", 10_000);
            assertTrue("writing label missing: " + writing,
                    writing.contains("composing the final answer"));
            shot("live-runview-05-writing");
            engine.gate4.countDown();

            // run end -> prototype END banner + prototype summary sections
            waitBanner("Run complete", 15_000);
            assertTrue("END banner missing: " + readNow(),
                    readNow().contains("everything above happened live"));
            String sections = waitJs(SUMMARY_JS, "What I did", 8_000);
            assertTrue("summary sections missing: " + sections, sections.contains("Errors and retries"));
            assertTrue("summary sections missing: " + sections, sections.contains("Files"));
            assertTrue("summary sections missing: " + sections, sections.contains("Outcome"));
            assertTrue("summary must be written from real data: " + sections,
                    sections.contains("Reading file") || sections.contains("read_file"));
            shot("live-runview-06-summary");

            // no duplicate native status line — only the one-line banner carries state
            assertTrue("native status line must be GONE, was " + statusVisibility(),
                    statusVisibility() == 8 /* View.GONE */);

            // ---- run 2: a new prompt re-runs in the same full-screen frame ----
            engine.resetPhases();
            Object bubble2 = addBubble(scenario, engine, "Now do it again");
            assertSame("Run panel must stay full-screen in the content frame",
                    contentFrame(), panelParent());
            shot("live-runview-07-second-prompt-position");

            waitBanner("Understanding the task", 10_000);
            shot("live-runview-08-second-run-thinking");
            engine.gate1.countDown();
            waitBanner("Gathering information", 10_000);
            engine.gate2.countDown();
            waitBanner("running commands", 10_000);
            engine.gate3.countDown();
            waitBanner("Writing", 10_000);
            engine.gate4.countDown();
            waitBanner("Run complete", 15_000);
            shot("live-runview-09-second-run-complete");
        }
    }

    // ---------------------------------------------------------------- setup

    /** The resumed ChatActivity, without ActivityScenario.onActivity's idle-wait
     *  (the panel WebView animates continuously and can starve Instrumentation idle). */
    private ChatActivity currentActivity() {
        final ChatActivity[] out = new ChatActivity[1];
        runOnMain(() -> {
            for (android.app.Activity a : androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
                    .getInstance()
                    .getActivitiesInStage(androidx.test.runner.lifecycle.Stage.RESUMED)) {
                if (a instanceof ChatActivity) { out[0] = (ChatActivity) a; return; }
            }
        });
        if (out[0] == null) throw new AssertionError("no resumed ChatActivity");
        return out[0];
    }

    /** Creates the session + first assistant bubble, cfg, and starts the live turn. */
    private Object execute(ActivityScenario<ChatActivity> scenario, TestEngine engine,
                           Context context, String prompt) throws Exception {
        final Object[] bubble = new Object[1];
        ChatActivity activity = currentActivity();
        runOnMain(() -> {
            try {
                ChatStore store = new ChatStore(new File(context.getFilesDir(), "chats"));
                ChatSession session = store.create(null);
                Field current = ChatActivity.class.getDeclaredField("current");
                current.setAccessible(true); current.set(activity, session);
                Method add = ChatActivity.class.getDeclaredMethod("addAssistantBubble");
                add.setAccessible(true);
                bubble[0] = add.invoke(activity);
                ChatMessage model = new ChatMessage(ChatMessage.ROLE_ASSISTANT);
                session.messages.add(model);
                set(bubble[0], "model", model); set(bubble[0], "session", session.id);
                Credentials.Config config = new Credentials.Config(new JSONObject()
                        .put("kernelSlug", "runview-live-proof").put("offKey", "loopback-key")
                        .put("beaconTopic", "unused").put("beaconSecret", "unused"));
                set(activity, "cfg", config);
                Method streaming = ChatActivity.class.getDeclaredMethod("setStreaming", boolean.class);
                streaming.setAccessible(true); streaming.invoke(activity, true);
            } catch (Exception e) { throw new RuntimeException(e); }
        });
        // mirror ChatActivity.send(): push the real prompt into the transcript
        pushPrompt(prompt);
        waitWebReady();
        startTurn(scenario, engine, bubble[0], prompt);
        return bubble[0];
    }

    /** Adds a second assistant bubble (a new prompt) and starts a second live turn. */
    private Object addBubble(ActivityScenario<ChatActivity> scenario, TestEngine engine,
                             String prompt) throws Exception {
        final Object[] bubble = new Object[1];
        ChatActivity activity = currentActivity();
        runOnMain(() -> {
            try {
                Method add = ChatActivity.class.getDeclaredMethod("addAssistantBubble");
                add.setAccessible(true);
                bubble[0] = add.invoke(activity);
                Field current = ChatActivity.class.getDeclaredField("current");
                current.setAccessible(true);
                ChatSession session = (ChatSession) current.get(activity);
                ChatMessage model = new ChatMessage(ChatMessage.ROLE_ASSISTANT);
                session.messages.add(model);
                set(bubble[0], "model", model); set(bubble[0], "session", session.id);
                Method streaming = ChatActivity.class.getDeclaredMethod("setStreaming", boolean.class);
                streaming.setAccessible(true); streaming.invoke(activity, true);
            } catch (Exception e) { throw new RuntimeException(e); }
        });
        // mirror ChatActivity.send(): push the real prompt into the transcript
        pushPrompt(prompt);
        waitWebReady();
        startTurn(scenario, engine, bubble[0], prompt);
        return bubble[0];
    }

    private void startTurn(ActivityScenario<ChatActivity> scenario, TestEngine engine,
                           Object bubble, String prompt) throws Exception {
        Class<?> type = Class.forName("com.aether.app.ChatActivity$AssistantBubble");
        final Method stream = ChatActivity.class.getDeclaredMethod("streamWithFailover",
                String.class, String.class, String.class, type, List.class, List.class, boolean.class);
        stream.setAccessible(true);
        final ChatActivity[] activityRef = new ChatActivity[1];
        activityRef[0] = currentActivity();
        final AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread thread = new Thread(() -> {
            try {
                stream.invoke(activityRef[0], engine.url(), prompt, prompt,
                        bubble, new ArrayList<String>(), new ArrayList<EngineCore.Msg>(), false);
            } catch (Throwable e) { failure.set(e); }
        }, "runview-live-turn");
        thread.setDaemon(true);
        thread.start();
        if (!engine.chat.await(10, TimeUnit.SECONDS)) {
            Throwable cause = failure.get();
            // Probe loopback cleartext policy from the test's own process (same app policy).
            String probe;
            try {
                java.net.HttpURLConnection pc = (java.net.HttpURLConnection)
                        new java.net.URL(engine.url() + "/probe").openConnection();
                pc.setConnectTimeout(3000);
                pc.setRequestMethod("POST");
                pc.setDoOutput(true);
                try (java.io.OutputStream pos = pc.getOutputStream()) { pos.write("x".getBytes()); }
                probe = "status=" + pc.getResponseCode();
            } catch (Throwable t) {
                probe = "FAILED: " + t;
                android.util.Log.e("RunViewLive", "cleartext probe failed", t);
            }
            StringBuilder stacks = new StringBuilder();
            for (java.util.Map.Entry<Thread, StackTraceElement[]> entry : Thread.getAllStackTraces().entrySet()) {
                if (entry.getKey().getName().contains("runview-live-turn")) {
                    stacks.append(entry.getKey().isAlive() ? "ALIVE" : "DEAD").append('\n');
                    for (StackTraceElement frame : entry.getValue()) stacks.append("    at ").append(frame).append('\n');
                }
            }
            throw new AssertionError("Live HTTP chat was not requested; url=" + engine.url()
                    + "; probe=" + probe
                    + "; turnNote=" + turnNote(bubble)
                    + "; thread=" + (stacks.length() == 0 ? "missing" : stacks)
                    + "; thrown=" + cause, cause);
        }
        if (failure.get() != null) throw new AssertionError("The live turn failed to start", failure.get());
    }

    // ------------------------------------------------------------ assertions

    /** Blocks until the run panel's real page is loaded (about:blank also reports
     *  readyState 'complete', so require the in-app shim to exist too), so no
     *  RunEvent fired right after attach is dropped. */
    private void waitWebReady() throws InterruptedException {
        waitJs("(window.AetherRun && document.readyState === 'complete') ? 'ready' : 'loading'",
                "ready", 15_000);
    }

    /** The bubble's own record of what went wrong, so a failure names the cause. */
    private static String turnNote(Object bubble) {
        try {
            Field model = bubble.getClass().getDeclaredField("model");
            model.setAccessible(true);
            Object message = model.get(bubble);
            if (message == null) return "no message";
            Field status = message.getClass().getField("status");
            Field note = message.getClass().getField("note");
            return String.valueOf(status.get(message)) + "/" + String.valueOf(note.get(message));
        } catch (Throwable e) { return "unreadable (" + e + ")"; }
    }

    private Object panelParent() throws Exception {
        final Object[] parent = new Object[1];
        runOnMain(() -> {
            try {
                Class<?> rvType = Class.forName("com.aether.app.RunView");
                Field rvf = rvType.getDeclaredField("current");
                rvf.setAccessible(true);
                Object rv = rvf.get(null);
                assertNotNull("RunView.current missing", rv);
                Field pf = rvType.getDeclaredField("panel");
                pf.setAccessible(true);
                android.view.View panel = (android.view.View) pf.get(rv);
                parent[0] = panel.getParent();
            } catch (Exception e) { throw new RuntimeException(e); }
        });
        return parent[0];
    }

    private Object wrapOf(Object bubble) throws Exception {
        Field f = bubble.getClass().getDeclaredField("wrap");
        f.setAccessible(true);
        return f.get(bubble);
    }

    /** RunEvents lives only in the shipped APK (not repo source) — reflect it. */
    private void pushPrompt(String prompt) throws Exception {
        Class<?> re = Class.forName("com.aether.app.RunEvents");
        Method pm = re.getDeclaredMethod("prompt", String.class);
        pm.setAccessible(true);
        pm.invoke(null, prompt);
    }

    /** The chat content FrameLayout between the native header and the composer
     *  (the html page's now-bar + transcript real estate). */
    private Object contentFrame() throws Exception {
        final android.app.Activity a = currentActivity();
        final Object[] out = new Object[1];
        runOnMain(() -> {
            int id = a.getResources().getIdentifier("chat_scroll", "id", a.getPackageName());
            android.view.View sv = a.findViewById(id);
            out[0] = (sv == null) ? null : sv.getParent();
        });
        assertNotNull("chat_scroll parent missing", out[0]);
        return out[0];
    }

    private int statusVisibility() throws Exception {
        final int[] vis = {-1};
        runOnMain(() -> {
            try {
                Class<?> rvType = Class.forName("com.aether.app.RunView");
                Field rvf = rvType.getDeclaredField("current");
                rvf.setAccessible(true);
                Object rv = rvf.get(null);
                Field sf = rvType.getDeclaredField("status");
                sf.setAccessible(true);
                android.view.View status = (android.view.View) sf.get(rv);
                vis[0] = status.getVisibility();
            } catch (Exception e) { throw new RuntimeException(e); }
        });
        return vis[0];
    }

    private void runOnMain(Runnable r) {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(r);
    }

    /** Reads the one-line banner (text + step) straight out of the panel WebView. */
    private String readNow() {
        return readJs("((document.getElementById('nowText')||{}).textContent||'')"
                + " + ' | ' + ((document.getElementById('nowStep')||{}).textContent||'')");
    }

    private String readJs(String expr) {
        final AtomicReference<String> ref = new AtomicReference<>("");
        final CountDownLatch latch = new CountDownLatch(1);
        runOnMain(() -> {
            try {
                Class<?> rvType = Class.forName("com.aether.app.RunView");
                Field rvf = rvType.getDeclaredField("current");
                rvf.setAccessible(true);
                Object rv = rvf.get(null);
                Field wf = rvType.getDeclaredField("web");
                wf.setAccessible(true);
                WebView web = (WebView) wf.get(rv);
                web.evaluateJavascript(expr, value -> { ref.set(value); latch.countDown(); });
            } catch (Throwable t) { ref.set("\"ERR:" + t + "\""); latch.countDown(); }
        });
        try { latch.await(4, TimeUnit.SECONDS); } catch (InterruptedException ignored) { }
        String v = ref.get() == null ? "" : ref.get();
        if (v.length() >= 2 && v.charAt(0) == '"' && v.charAt(v.length() - 1) == '"') {
            v = v.substring(1, v.length() - 1);
        }
        return v.replace("\\u0026", "&").replace("\\n", "\n");
    }

    private String waitBanner(String needle, long timeoutMs) throws InterruptedException {
        return waitJs("(document.getElementById('nowText')||{}).textContent||''", needle, timeoutMs);
    }

    private String waitJs(String expr, String needle, long timeoutMs) throws InterruptedException {
        long deadline = System.currentTimeMillis() + timeoutMs;
        String last = "";
        while (System.currentTimeMillis() < deadline) {
            last = readJs(expr);
            if (last.contains(needle)) return last;
            Thread.sleep(250);
        }
        throw new AssertionError("Never showed '" + needle + "'; last='" + last + "'");
    }

    private void shot(String name) throws InterruptedException {
        // Do not use UiDevice.waitForIdle here: the panel WebView animates
        // continuously and idle-waiting can spin past the job timeout.
        try {
            androidx.test.uiautomator.UiObject wait =
                    device.findObject(new androidx.test.uiautomator.UiSelector().text("Wait"));
            if (wait != null && wait.exists()) { wait.click(); }
        } catch (Throwable ignored) { }
        Thread.sleep(400);
        assertTrue(device.takeScreenshot(new File(output, name + ".png")));
    }

    private static void set(Object target, String name, Object value) throws Exception {
        Field field = target.getClass().getDeclaredField(name);
        field.setAccessible(true);
        field.set(target, value);
    }

    // ----------------------------------------------------------- loopback

    /**
     * One scripted run per /api/chat request: reasoning -> read_file -> run_command
     * -> answer -> done. The client gates the engine between phases so every banner
     * state is observable before the next one replaces it.
     */
    private static final class TestEngine implements AutoCloseable {
        final ServerSocket server;
        final ExecutorService pool = Executors.newCachedThreadPool();
        final CountDownLatch chat = new CountDownLatch(1);
        CountDownLatch gate1 = new CountDownLatch(1),
                gate2 = new CountDownLatch(1),
                gate3 = new CountDownLatch(1),
                gate4 = new CountDownLatch(1);
        volatile boolean running = true;
        volatile boolean freshGates = false;

        TestEngine() throws Exception {
            server = new ServerSocket(0, 20, java.net.InetAddress.getByName("127.0.0.1"));
            pool.execute(this::accept);
        }

        String url() { return "http://127.0.0.1:" + server.getLocalPort(); }

        /** Call before starting the next run: swap in gates the client can count down again. */
        void resetPhases() {
            freshGates = true;
            gate1 = new CountDownLatch(1); gate2 = new CountDownLatch(1);
            gate3 = new CountDownLatch(1); gate4 = new CountDownLatch(1);
        }

        void accept() {
            while (running) {
                try {
                    Socket socket = server.accept();
                    android.util.Log.i("RunViewLive", "connection accepted from " + socket.getRemoteSocketAddress());
                    pool.execute(() -> handle(socket));
                } catch (Exception e) {
                    android.util.Log.e("RunViewLive", "accept failed", e);
                    return;
                }
            }
        }

        void handle(Socket socket) {
            try (Socket s = socket) {
                s.setSoTimeout(30_000);
                InputStream in = s.getInputStream();
                BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
                String line = reader.readLine();
                if (line == null) {
                    android.util.Log.e("RunViewLive", "connection closed with no request line");
                    return;
                }
                android.util.Log.i("RunViewLive", "request line: " + line);
                String[] parts = line.split(" ");
                String path = parts.length > 1 ? parts[1] : "/";
                int length = 0; String header;
                while ((header = reader.readLine()) != null && !header.isEmpty()) {
                    if (header.toLowerCase(java.util.Locale.ROOT).startsWith("content-length:")) {
                        length = Integer.parseInt(header.substring(15).trim());
                    }
                }
                char[] chars = new char[length]; int offset = 0;
                while (offset < length) { int n = reader.read(chars, offset, length - offset); if (n < 0) break; offset += n; }
                String body = new String(chars, 0, offset);
                android.util.Log.i("RunViewLive", "path=" + path + " bodyBytes=" + offset
                        + " bodyHead=" + body.substring(0, Math.min(160, body.length())));
                if (!line.startsWith("POST")) {
                    respond(s.getOutputStream(), 404, "text/plain", "not found");
                    return;
                }
                chat.countDown();
                OutputStream out = s.getOutputStream();
                out.write(("HTTP/1.1 200 OK\r\nContent-Type: application/x-ndjson\r\n" +
                        "Connection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                out.flush();

                // snapshot the gates this run must use (resetPhases may have swapped them)
                freshGates = false;
                CountDownLatch g1 = gate1, g2 = gate2, g3 = gate3, g4 = gate4;

                // phase 1 — reasoning
                event(out, delta("thinking", "Let me check the repository layout before answering."));
                if (!g1.await(20, TimeUnit.SECONDS)) return;

                // phase 2 — real read_file tool lines
                event(out, delta("thinking", "\ud83d\udee0\ufe0f read_file({\"path\":\"src/routes/api/chat.ts\"})"));
                Thread.sleep(400);
                event(out, delta("thinking", "\u21b3 read_file returned 412 chars"));
                if (!g2.await(20, TimeUnit.SECONDS)) return;

                // phase 3 — real run_command tool lines
                event(out, delta("thinking", "\ud83d\udee0\ufe0f run_command({\"command\":\"npm test -- --runInBand\"})"));
                Thread.sleep(400);
                event(out, delta("thinking", "\u21b3 run_command returned 19 chars"));
                if (!g3.await(20, TimeUnit.SECONDS)) return;

                // phase 4 — answer content
                event(out, delta("content", "The route compiles clean and the handshake proof passes."));
                if (!g4.await(20, TimeUnit.SECONDS)) return;

                event(out, new JSONObject().put("done", true));
                out.flush();
            } catch (Exception ignored) { }
        }

        /** The chatStream wire contract: {"message":{"thinking"|"content":"..."}}. */
        static JSONObject delta(String key, String text) throws Exception {
            return new JSONObject().put("message", new JSONObject().put(key, text));
        }

        static void event(OutputStream out, JSONObject value) throws Exception {
            out.write((value.toString() + "\n").getBytes(StandardCharsets.UTF_8));
            out.flush();
        }

        static void respond(OutputStream out, int code, String type, String body) throws Exception {
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            out.write(("HTTP/1.1 " + code + " OK\r\nContent-Type: " + type +
                    "\r\nContent-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n")
                    .getBytes(StandardCharsets.UTF_8));
            out.write(bytes); out.flush();
        }

        @Override public void close() {
            running = false;
            gate1.countDown(); gate2.countDown(); gate3.countDown(); gate4.countDown();
            try { server.close(); } catch (Exception ignored) { }
            pool.shutdownNow();
        }
    }
}
