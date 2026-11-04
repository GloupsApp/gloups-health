import { Global, Module } from '@nestjs/common';
import { AgentService } from './agent.service';
import { PrismaModule } from '../prisma/prisma.module';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [AgentService],
  exports: [AgentService],
})
export class AiModule {}
