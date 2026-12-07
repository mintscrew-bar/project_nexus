import { UnauthorizedException } from "@nestjs/common";
import { DesktopDeviceGuard } from "./desktop-device.guard";

function contextWith(headers: Record<string, string>) {
  const request: any = { headers };
  return {
    request,
    ctx: {
      switchToHttp: () => ({ getRequest: () => request }),
    } as never,
  };
}

describe("DesktopDeviceGuard", () => {
  const authenticate = jest.fn();
  const guard = new DesktopDeviceGuard({ authenticate } as never);

  beforeEach(() => authenticate.mockReset());

  it("Authorization 헤더가 없으면 401", async () => {
    const { ctx } = contextWith({});
    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("Device 가 아닌 방식(Bearer)이면 401", async () => {
    const { ctx } = contextWith({ authorization: "Bearer abc" });
    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("끊긴·모르는 열쇠면 401", async () => {
    authenticate.mockResolvedValue(null);
    const { ctx } = contextWith({ authorization: "Device nxd_gone" });
    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    expect(authenticate).toHaveBeenCalledWith("nxd_gone");
  });

  it("살아 있는 열쇠면 request.desktopDevice 를 채우고 통과", async () => {
    authenticate.mockResolvedValue({ id: "dev-1", userId: "user-1" });
    const { ctx, request } = contextWith({ authorization: "Device nxd_ok" });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.desktopDevice).toEqual({ id: "dev-1", userId: "user-1" });
  });
});
