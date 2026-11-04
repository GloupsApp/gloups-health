import { Controller, Get } from '@nestjs/common';
import type { Progress } from '@mioum/contracts';
import { CurrentUser } from '../auth/current-user.decorator';
import { ProgressService } from './progress.service';

@Controller('progress')
export class ProgressController {
  constructor(private readonly progress: ProgressService) {}

  @Get()
  async get(@CurrentUser() userId: string): Promise<Progress> {
    return this.progress.get(userId);
  }
}
