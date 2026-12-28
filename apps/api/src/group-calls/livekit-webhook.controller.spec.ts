import { UnauthorizedException } from '@nestjs/common';
import { LiveKitWebhookController } from './livekit-webhook.controller';

describe('LiveKitWebhookController', () => {
  it('rejects requests with invalid webhook signature', async () => {
    const livekit = {
      verifyWebhookEvent: jest.fn().mockRejectedValue(new Error('bad sig')),
    } as any;
    const groupCalls = { handleWebhookEvent: jest.fn() } as any;
    const controller = new LiveKitWebhookController(livekit, groupCalls);

    await expect(
      controller.handleLiveKitWebhook({ rawBody: Buffer.from('{}') } as any, 'Bearer bad'),
    ).rejects.toThrow(UnauthorizedException);
    expect(groupCalls.handleWebhookEvent).not.toHaveBeenCalled();
  });

  it('forwards verified webhook events to GroupCallsService', async () => {
    const event = { event: 'room_finished', room: { name: 'gcall_room_1' } };
    const livekit = {
      verifyWebhookEvent: jest.fn().mockResolvedValue(event),
    } as any;
    const groupCalls = { handleWebhookEvent: jest.fn().mockResolvedValue(undefined) } as any;
    const controller = new LiveKitWebhookController(livekit, groupCalls);

    const res = await controller.handleLiveKitWebhook(
      { rawBody: Buffer.from(JSON.stringify(event)) } as any,
      'Bearer valid',
    );
    expect(res).toEqual({ received: true });
    expect(groupCalls.handleWebhookEvent).toHaveBeenCalledWith(event);
  });
});
