import { Body, Controller, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { ImportService } from './import.service';
import { PreviewImportDto, CommitImportDto, AiPreviewDto, TriageDto } from './dto';

@Controller('import')
export class ImportController {
  constructor(private readonly service: ImportService) {}

  @Post('preview')
  preview(@CurrentUser() user: AuthUser, @Body() dto: PreviewImportDto) {
    return this.service.preview(user.id, dto.accountId, dto.csv, dto.mapping);
  }

  @Post('ai-preview')
  aiPreview(@CurrentUser() user: AuthUser, @Body() dto: AiPreviewDto) {
    return this.service.aiPreview(user.id, dto.accountId, {
      content: dto.content,
      fileBase64: dto.fileBase64,
      mediaType: dto.mediaType,
    });
  }

  @Post('triage')
  triage(@CurrentUser() user: AuthUser, @Body() dto: TriageDto) {
    return this.service.triage(user.id, dto.files);
  }

  @Post('commit')
  commit(@CurrentUser() user: AuthUser, @Body() dto: CommitImportDto) {
    return this.service.commit(user.id, dto.accountId, dto.items);
  }
}
