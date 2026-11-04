import { Controller, HttpCode, Module, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaModule } from '../prisma/prisma.module';
import { AdaptService } from './adapt.service';

/** What the notice on the day screen can do: take it, or give it back. */
@Controller('objective')
export class ObjectiveController {
  constructor(private readonly adapt: AdaptService) {}

  @Post('seen')
  @HttpCode(204)
  async seen(@CurrentUser() userId: string): Promise<void> {
    await this.adapt.acknowledge(userId);
  }

  @Post('undo')
  @HttpCode(204)
  async undo(@CurrentUser() userId: string): Promise<void> {
    await this.adapt.undo(userId);
  }
}

@Module({
  imports: [PrismaModule],
  controllers: [ObjectiveController],
  providers: [AdaptService],
  exports: [AdaptService],
})
export class ObjectiveModule {}
