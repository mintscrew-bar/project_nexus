import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { DesktopPresenceService } from "./desktop-presence.service";
import { DesktopPresenceDto } from "./dto/presence.dto";

/** 앱이 알린 롤 활동 → 저장하고, 바뀌었으면 친구들에게 알린다 */
describe("DesktopPresenceService", () => {
  const make = (changed: boolean) => {
    const presence = { setLolActivity: jest.fn().mockReturnValue(changed) };
    const gateway = {
      notifyLolActivity: jest.fn().mockResolvedValue(undefined),
    };
    return {
      presence,
      gateway,
      service: new DesktopPresenceService(presence as never, gateway as never),
    };
  };

  it("바뀌었으면 친구들에게 알린다", async () => {
    const { presence, gateway, service } = make(true);
    await service.record("u1", { lol: { kind: "inGame", custom: true } });
    expect(presence.setLolActivity).toHaveBeenCalledWith("u1", {
      kind: "inGame",
      custom: true,
    });
    expect(gateway.notifyLolActivity).toHaveBeenCalledWith("u1");
  });

  it("같은 활동(1분 하트비트)이면 알리지 않는다", async () => {
    const { gateway, service } = make(false);
    await service.record("u1", { lol: { kind: "inGame", custom: true } });
    expect(gateway.notifyLolActivity).not.toHaveBeenCalled();
  });

  it("활동 없음(null)도 받는다", async () => {
    const { presence, service } = make(true);
    await service.record("u1", { lol: null });
    expect(presence.setLolActivity).toHaveBeenCalledWith("u1", null);
  });
});

describe("DesktopPresenceDto", () => {
  const errors = (body: unknown) =>
    validateSync(plainToInstance(DesktopPresenceDto, body)).length;
  it("밴픽 중·게임 중·없음만 받는다", () => {
    expect(errors({ lol: { kind: "champSelect", custom: false } })).toBe(0);
    expect(errors({ lol: { kind: "inGame", custom: true } })).toBe(0);
    expect(errors({ lol: null })).toBe(0);
    expect(
      errors({ lol: { kind: "spectating", custom: true } }),
    ).toBeGreaterThan(0);
    expect(errors({ lol: { kind: "inGame", custom: "yes" } })).toBeGreaterThan(
      0,
    );
  });
});
