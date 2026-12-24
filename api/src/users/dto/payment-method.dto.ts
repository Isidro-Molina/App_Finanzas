import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { SUPPORTED_CURRENCIES } from '../user-preferences.constants';

export const PAYMENT_METHOD_CURRENCIES = [
  'ALL',
  ...SUPPORTED_CURRENCIES,
] as const;
export type PaymentMethodCurrency = (typeof PAYMENT_METHOD_CURRENCIES)[number];

export interface StoredPaymentMethod {
  id: string;
  bank: string;
  alias: string;
  currency: PaymentMethodCurrency;
  isDefault: boolean;
}

export class PaymentMethodDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  id?: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Indicá el banco o billetera' })
  @MaxLength(60)
  bank: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Indicá el Alias, CVU o CBU' })
  @MaxLength(80)
  alias: string;

  @IsOptional()
  @IsIn(PAYMENT_METHOD_CURRENCIES, {
    message: 'Moneda de cuenta de cobro no soportada',
  })
  currency?: PaymentMethodCurrency;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
