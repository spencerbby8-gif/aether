package com.aether.app.core;

import java.util.ArrayList;
import java.util.List;

/**
 * Groups the engine's real agent steps into ordered phases for display.
 *
 * Two rules keep this honest:
 *
 *   1. Only steps that {@link AgentActivity} produced are grouped. A phase is
 *      never invented to fill space, and an empty run yields an empty list.
 *   2. Grouping is by CONSECUTIVE runs, never by category across the whole
 *      task. If the agent searched, ran a command and searched again, that is
 *      three phases in that order -- the display must not reorder history to
 *      look tidier than it was.
 *
 * Pure Java on purpose: no Android types, so the ordering and duration rules
 * are covered by scripts/proofs/TaskTimelineGroupingProof.java.
 */
public final class AgentRun {

    public enum Kind { REASONING, GATHER, BROWSE, EXECUTE, CREATE, OTHER }

    /** One displayable block: a heading plus the steps that belong to it. */
    public static final class Phase {
        public final Kind kind;
        public final List<AgentActivity.Step> steps = new ArrayList<>();
        /** True when this block has no steps at all (the reasoning block). */
        public final boolean synthetic;
        public boolean running;
        /** Wall time a synthetic (reasoning) block took, from the engine's own
            reasoning markers. 0 for step-bearing phases, which derive their
            duration from their steps. */
        public long reasoningMs;

        Phase(Kind kind, boolean synthetic) {
            this.kind = kind;
            this.synthetic = synthetic;
        }

        public String title() { return titleFor(kind); }

        public String glyph() { return glyphFor(kind); }

        public int total() { return steps.size(); }

        public int done() {
            int n = 0;
            for (AgentActivity.Step s : steps) if (s.done) n++;
            return n;
        }

        /** Wall time this block spent, from the steps themselves. */
        public long durationMs() {
            if (synthetic) return reasoningMs;
            long total = 0;
            for (AgentActivity.Step s : steps) total += s.durationMs;
            return total;
        }

        /** "2 of 3" style sub-label; empty for a synthetic block. */
        public String countLabel() {
            if (synthetic) return "";
            int done = done(), total = total();
            return done >= total ? total + (total == 1 ? " step" : " steps")
                    : done + " of " + total;
        }
    }

    private AgentRun() { }

    /**
     * Consecutive same-kind steps become one phase, in the order they happened.
     * Reasoning cycles are interleaved at their real position: a cycle that
     * began after N steps sits after those steps' phase, so a turn that thinks,
     * acts, then thinks again shows each "thought for Xs" block where it
     * actually occurred -- not just the first one at the top.
     *
     * @param steps      exactly what the engine reported, never padded
     * @param cycles     every reasoning cycle, in event order (may be null/empty)
     * @param now        current time on the turn-relative clock the cycles are
     *                   stamped with, so an open cycle's live elapsed resolves
     * @param turnRunning whether the turn is still in progress
     */
    public static List<Phase> of(List<AgentActivity.Step> steps,
                                 List<AgentActivity.ReasoningCycle> cycles,
                                 long now,
                                 boolean turnRunning) {
        List<Phase> phases = new ArrayList<>();
        if (steps == null) steps = new ArrayList<>();

        // Build an ordered stream of items: steps and reasoning cycles merged
        // by position. A cycle at position P sits after the first P steps.
        List<Object> items = new ArrayList<>();
        int si = 0;
        if (cycles != null) {
            for (AgentActivity.ReasoningCycle c : cycles) {
                while (si < steps.size() && si < c.position) {
                    items.add(steps.get(si));
                    si++;
                }
                items.add(c);
            }
        }
        while (si < steps.size()) {
            items.add(steps.get(si));
            si++;
        }

        // Group consecutive same-kind steps into one phase; a reasoning cycle
        // is its own synthetic phase.
        Phase current = null;
        for (Object item : items) {
            if (item instanceof AgentActivity.ReasoningCycle) {
                AgentActivity.ReasoningCycle c = (AgentActivity.ReasoningCycle) item;
                Phase rb = new Phase(Kind.REASONING, true);
                rb.reasoningMs = c.elapsedMs(now);
                // Only an open cycle is "running" (Thinking...); a closed one
                // shows its final "thought for Xs". An open cycle is always the
                // last item, because a tool or the answer would have closed it.
                rb.running = turnRunning && c.endMs < 0;
                phases.add(rb);
                current = null;
            } else {
                AgentActivity.Step step = (AgentActivity.Step) item;
                Kind kind = kindFor(step.tool);
                if (current == null || current.kind != kind) {
                    current = new Phase(kind, false);
                    phases.add(current);
                }
                current.steps.add(step);
                if (!step.done) current.running = true;
            }
        }
        return phases;
    }

    /**
     * Where a tool belongs. Unknown tools are still shown -- the engine
     * announced them, so hiding them would be the dishonest option -- under
     * "Working" rather than being guessed into a category.
     */
    public static Kind kindFor(String tool) {
        if (tool == null) return Kind.OTHER;
        switch (tool) {
            case "web_search":
            case "fetch_page":
            case "crawl_site":
            case "list_files":
            case "package_files":
                return Kind.GATHER;
            case "browser":
                return Kind.BROWSE;
            case "run_command":
                return Kind.EXECUTE;
            case "generate_image":
            case "generate_voice":
                return Kind.CREATE;
            default:
                return Kind.OTHER;
        }
    }

    public static String titleFor(Kind kind) {
        switch (kind) {
            case REASONING: return "Understanding the task";
            case GATHER:    return "Gathering information";
            case BROWSE:    return "Browsing the web";
            case EXECUTE:   return "Running commands";
            case CREATE:    return "Creating media";
            default:        return "Working";
        }
    }

    public static String glyphFor(Kind kind) {
        switch (kind) {
            case REASONING: return "\u2733";
            case GATHER:    return "\u2315";
            case BROWSE:    return "\u2197";
            case EXECUTE:   return "\u203a";
            case CREATE:    return "\u2726";
            default:        return "\u2022";
        }
    }

    /** Total wall time across every reported step. */
    public static long totalDurationMs(List<Phase> phases) {
        long total = 0;
        for (Phase p : phases) total += p.durationMs();
        return total;
    }

    /** Steps still open anywhere in the run, for the live header. */
    public static int openSteps(List<Phase> phases) {
        int n = 0;
        for (Phase p : phases) n += p.total() - p.done();
        return n;
    }
}
