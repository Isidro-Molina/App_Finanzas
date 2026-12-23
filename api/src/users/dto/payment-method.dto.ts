import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

export const PAYMENT_METHOD_CURRENCIES = [
  'ALL',
  'ARS',
  'USD',
  'EUR',
  'BRL',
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
    message: 'currency debe ser ALL, ARS, USD, EUR o BRL',
  })
  currency?: PaymentMethodCurrency;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
