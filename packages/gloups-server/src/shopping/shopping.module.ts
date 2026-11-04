import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { ShoppingItem } from '@mioum/contracts';
import { shoppingInputSchema } from '@mioum/contracts';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaModule } from '../prisma/prisma.module';
import { ShoppingService } from './shopping.service';

const checkSchema = z.object({ checked: z.boolean() });

/** What to buy, and what is already in the trolley. */
@Controller('shopping')
export class ShoppingController {
  constructor(private readonly shopping: ShoppingService) {}

  @Get()
  async list(@CurrentUser() userId: string): Promise<{ items: ShoppingItem[] }> {
    return { items: await this.shopping.list(userId) };
  }

  @Post()
  async add(@CurrentUser() userId: string, @Body() body: unknown): Promise<ShoppingItem> {
    const parsed = shoppingInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.shopping.add(userId, parsed.data);
  }

  /** Everything a planned meal needs, in one gesture. */
  @Post('planned/:id')
  async fromPlanned(
    @CurrentUser() userId: string,
    @Param('id') id: string,
  ): Promise<{ items: ShoppingItem[] }> {
    return { items: await this.shopping.addFromPlanned(userId, id) };
  }

  @Patch(':id')
  async check(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<ShoppingItem> {
    const parsed = checkSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.shopping.check(userId, id, parsed.data.checked);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() userId: string, @Param('id') id: string): Promise<void> {
    await this.shopping.remove(userId, id);
  }

  /** The whole list, or only what has been ticked. */
  @Delete()
  @HttpCode(204)
  async clear(@CurrentUser() userId: string, @Query('only') only?: string): Promise<void> {
    await this.shopping.clear(userId, only === 'checked');
  }
}

@Module({
  imports: [PrismaModule],
  controllers: [ShoppingController],
  providers: [ShoppingService],
  exports: [ShoppingService],
})
export class ShoppingModule {}
