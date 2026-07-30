import { IsBoolean, IsOptional } from 'class-validator';

/** Partial update: the panel sends only the toggle that moved. */
export class AdminSettingsDto {
  @IsOptional()
  @IsBoolean()
  registrationEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  demoEnabled?: boolean;
}
