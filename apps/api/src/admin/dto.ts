import { IsBoolean } from 'class-validator';

export class RegistrationSettingDto {
  @IsBoolean()
  registrationEnabled!: boolean;
}
