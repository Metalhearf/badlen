import { Type } from 'class-transformer';
import { IsArray, IsIn, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';

class MappingDto {
  @IsOptional() @IsString() delimiter?: string;
  @IsOptional() @IsString() dateColumn?: string;
  @IsOptional() @IsString() amountColumn?: string;
  @IsOptional() @IsString() labelColumn?: string;
}

export class PreviewImportDto {
  @IsString()
  accountId!: string;

  @IsString()
  @MaxLength(2_000_000)
  csv!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => MappingDto)
  mapping?: MappingDto;
}

export class StagedItemDto {
  @IsString() date!: string;
  @IsString() amount!: string;
  @IsString() label!: string;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() fee?: string;
  @IsOptional() @IsString() tax?: string;
  @IsOptional() @IsString() dedupHash?: string;
}

export class AiPreviewDto {
  @IsString()
  accountId!: string;

  // Either raw text/CSV content, or a base64 file (PDF/image) below.
  @IsOptional()
  @IsString()
  @MaxLength(2_000_000)
  content?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20_000_000)
  fileBase64?: string;

  @IsOptional()
  @IsIn(['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'])
  mediaType?: string;
}

class TriageFileDto {
  @IsString() name!: string;
  @IsOptional() @IsString() @MaxLength(2_000_000) content?: string;
  @IsOptional() @IsString() @MaxLength(20_000_000) fileBase64?: string;
  @IsOptional()
  @IsIn(['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'])
  mediaType?: string;
}

export class TriageDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TriageFileDto)
  files!: TriageFileDto[];
}

export class CommitImportDto {
  @IsString()
  accountId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StagedItemDto)
  items!: StagedItemDto[];
}
