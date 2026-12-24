import { IsIn, IsOptional } from 'class-validator';
import {
  SUPPORTED_CURRENCIES,
  type CurrencyCode,
} from 'src/users/user-preferences.constants';

export class ToggleSplitPaidDto {
  @IsOptional()
  @IsIn(SUPPORTED_CURRENCIES, {
    message: 'Moneda de pago no soportada',
  })
  paidCurrency?: CurrencyCode;
}
