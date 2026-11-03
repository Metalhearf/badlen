import { IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { says, saysLimit } from '../common/dto-message';

export class StartBankAuthDto {
  @IsString(says('bankSync.bankNotText'))
  @MaxLength(200, saysLimit('bankSync.bankTooLong'))
  name!: string;

  @Matches(/^[A-Z]{2}$/, says('bankSync.countryFormat'))
  country!: string;
}

export class ChooseBankAccountDto {
  @IsUUID('all', says('bankSync.choiceFormat'))
  uid!: string;
}
