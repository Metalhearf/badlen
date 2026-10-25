import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { says, saysLimit } from '../common/dto-message';

/** Partial update: the panel sends only the toggle that moved. */
export class AdminSettingsDto {
  @IsOptional()
  @IsBoolean(says('admin.registrationEnabledNotBoolean'))
  registrationEnabled?: boolean;

  @IsOptional()
  @IsBoolean(says('admin.demoEnabledNotBoolean'))
  demoEnabled?: boolean;
}

export class UserRoleDto {
  @IsIn(['admin', 'user'], saysLimit('admin.roleUnknown'))
  role!: 'admin' | 'user';
}
