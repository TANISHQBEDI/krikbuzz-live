import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { SIM_COMMANDS_CHANNEL } from '../../infra/events/channels.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { Auth } from '../auth/auth.decorators.js';
import { FeedService } from '../feed/feed.service.js';
import { type SimCommand, type SimulateBody, SimulateBodySchema } from './sim-command.js';

/**
 * Admin control of the simulator. The API never bowls balls itself (single writer): it sends a command to the
 * Worker over Redis and answers 202 Accepted.
 */
@Controller('matches')
export class SimulateController {
  constructor(
    private readonly redis: RedisService,
    private readonly feed: FeedService,
  ) {}

  @Post(':id/simulate')
  @HttpCode(202)
  @Auth('admin')
  async simulate(
    @Param('id') id: string,
    @Body({ schema: SimulateBodySchema }) body: SimulateBody,
  ): Promise<{ accepted: true; command: SimCommand }> {
    await this.feed.requireMatch(id);
    const command: SimCommand = {
      matchId: id,
      action: body.action,
      ...(body.speedMs ? { speedMs: body.speedMs } : {}),
    };
    await this.redis.publish(SIM_COMMANDS_CHANNEL, JSON.stringify(command));
    return { accepted: true, command };
  }
}
