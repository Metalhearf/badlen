import { IsArray, IsOptional, IsString, ArrayMaxSize } from 'class-validator';

export class PreviewDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(25)
  @IsString({ each: true })
  btc?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(25)
  @IsString({ each: true })
  eth?: string[];
}
