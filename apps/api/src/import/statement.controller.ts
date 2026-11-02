import { Body, Controller, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { StatementService } from './statement.service';
import { StatementDto } from './dto';

/** The import screen's two steps: nothing is written until the second. */
@Controller('import/statement')
export class StatementController {
  constructor(private readonly statements: StatementService) {}

  @Post('preview')
  preview(@CurrentUser() user: AuthUser, @Body() dto: StatementDto) {
    return this.statements.preview(user.id, dto);
  }

  @Post()
  commit(@CurrentUser() user: AuthUser, @Body() dto: StatementDto) {
    return this.statements.commit(user.id, dto);
  }
}
