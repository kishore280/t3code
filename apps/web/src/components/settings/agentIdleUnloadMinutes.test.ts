import { describe, expect, it, vi } from "vite-plus/test";

import { commitAgentIdleUnloadMinutes } from "./SettingsPanels.tsx";

const fakeInput = (value: string) => ({ value }) as HTMLInputElement;

describe("commitAgentIdleUnloadMinutes", () => {
  it("saves a whole number from 1 to 240", () => {
    for (const value of ["1", "30", "240"]) {
      const save = vi.fn();
      commitAgentIdleUnloadMinutes(fakeInput(value), 2, save);
      expect(save).toHaveBeenCalledWith({ agentIdleUnloadMinutes: Number(value) });
    }
  });

  it("does not save an unchanged value", () => {
    const save = vi.fn();
    commitAgentIdleUnloadMinutes(fakeInput("2"), 2, save);
    expect(save).not.toHaveBeenCalled();
  });

  it("puts the saved value back for input that is out of range or not whole", () => {
    for (const value of ["0", "-5", "241", "2.5", "", "abc"]) {
      const save = vi.fn();
      const input = fakeInput(value);
      commitAgentIdleUnloadMinutes(input, 7, save);
      expect(save).not.toHaveBeenCalled();
      expect(input.value).toBe("7");
    }
  });
});
