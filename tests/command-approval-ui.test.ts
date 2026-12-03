// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CommandApprovalCard } from "@/components/agent-ui";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const pendingApproval = {
  id: "d".repeat(32),
  session: "session-42",
  engine: "a" as const,
  tool: "run_command" as const,
  command: "rm -rf /tmp/only-test-directory",
  status: "pending" as const,
  updatedAt: Date.now(),
};

describe("shell-command approval card", () => {
  it("shows the exact command and calls the one-time decision callback", () => {
    const onResolve = vi.fn();
    render(React.createElement(CommandApprovalCard, { approval: pendingApproval, onResolve }));

    expect(screen.getByText("Shell command approval required")).toBeTruthy();
    expect(screen.getByText(pendingApproval.command).textContent).toContain(pendingApproval.command);
    expect(screen.getByText(/Nothing runs until you approve/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Approve once/i }));
    expect(onResolve).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole("button", { name: /Deny/i }));
    expect(onResolve).toHaveBeenCalledWith(false);
  });

  it("does not render decision controls after the command is denied", () => {
    render(
      React.createElement(CommandApprovalCard, {
        approval: { ...pendingApproval, status: "denied", note: "Denied; the command was not executed." },
        onResolve: vi.fn(),
      }),
    );
    expect(screen.getByText("Command denied")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Approve once/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Deny/i })).toBeNull();
  });
});
